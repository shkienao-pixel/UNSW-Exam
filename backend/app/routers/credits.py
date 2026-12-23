"""Credits routes.

User routes:
- GET  /credits/balance
- POST /credits/check
- POST /credits/deduct
- GET  /credits/transactions
- POST /credits/checkout
- POST /credits/webhook  (Stripe webhook, no auth)

Admin route:
- POST /admin/credits/grant
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool
from supabase import Client

from app.core.admin_access import require_manager
from app.core.config import get_settings
from app.core.dependencies import get_current_user, get_db, require_member
from app.core.exceptions import InsufficientCreditsError
from app.services import checkout, credit_service

router = APIRouter()
admin_router = APIRouter()


class BalanceOut(BaseModel):
    balance: int


class CreditCheckRequest(BaseModel):
    type_: str


class CreditCheckOut(BaseModel):
    ok: bool = True
    balance: int
    required: int


class DeductRequest(BaseModel):
    type_: str


class GrantRequest(BaseModel):
    user_id: str
    amount: int
    note: str | None = None


class CheckoutRequest(BaseModel):
    package: str
    success_url: str
    cancel_url: str


class CheckoutOut(BaseModel):
    checkout_url: str
    session_id: str


def _resolve_cost(type_: str) -> int:
    valid_types = set(credit_service.COSTS.keys())
    if type_ not in valid_types:
        raise HTTPException(status_code=422, detail=f"type_ must be one of: {sorted(valid_types)}")
    return credit_service.COSTS[type_]


@router.get("/balance", response_model=BalanceOut)
def get_balance(
    current_user: dict = Depends(get_current_user),
    db: Client = Depends(get_db),
) -> BalanceOut:
    balance = credit_service.get_balance(db, current_user["id"])
    return BalanceOut(balance=balance)


@router.post("/check", response_model=CreditCheckOut)
def check_credits(
    body: CreditCheckRequest,
    current_user: dict = Depends(get_current_user),
    db: Client = Depends(get_db),
) -> CreditCheckOut:
    """Validate token + verify balance is enough for a credit type (without deducting)."""
    required = _resolve_cost(body.type_)
    balance = credit_service.get_balance(db, current_user["id"])
    if balance < required:
        raise InsufficientCreditsError(balance=balance, required=required)
    return CreditCheckOut(ok=True, balance=balance, required=required)


@router.post("/deduct", response_model=BalanceOut)
def deduct_credits(
    body: DeductRequest,
    current_user: dict = Depends(require_member),
    db: Client = Depends(get_db),
) -> BalanceOut:
    """Deduct credits for a specific operation and return latest balance."""
    required = _resolve_cost(body.type_)
    result = credit_service.change(db, current_user["id"], -required, body.type_)
    return BalanceOut(balance=result["balance"])


@router.get("/transactions")
def get_transactions(
    current_user: dict = Depends(get_current_user),
    db: Client = Depends(get_db),
) -> list:
    return credit_service.list_transactions(db, current_user["id"])


@router.post("/checkout", response_model=CheckoutOut)
def create_checkout(
    body: CheckoutRequest,
    current_user: dict = Depends(require_member),
    db: Client = Depends(get_db),
) -> CheckoutOut:
    """创建 Stripe Checkout Session，返回跳转 URL。"""
    return CheckoutOut(
        **checkout.start_checkout(
            db, get_settings(), current_user["id"], body.package, body.success_url, body.cancel_url
        )
    )


@router.post("/webhook")
async def stripe_webhook(request: Request, db: Client = Depends(get_db)) -> JSONResponse:
    """Stripe Webhook — 处理 checkout.session.completed，发放积分。"""
    confirmation = checkout.accepted_payment(
        await request.body(),
        request.headers.get("stripe-signature", ""),
        get_settings().stripe_webhook_secret,
    )
    if confirmation:
        await run_in_threadpool(checkout.settle, db, confirmation)
    return JSONResponse({"received": True})


@admin_router.post("/credits/grant")
def admin_grant(
    body: GrantRequest,
    db: Client = Depends(get_db),
    _: None = Depends(require_manager),
) -> dict:
    result = credit_service.change(
        db, body.user_id, body.amount, "admin_grant", note=body.note, clamp=True
    )
    return {"transaction": result["transaction"], "new_balance": result["balance"]}
