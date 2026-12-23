"""Administration for users."""

from __future__ import annotations

import logging
from typing import Any, Optional
from urllib.parse import unquote

from fastapi import (
    APIRouter,
    Depends,
    Header,
    HTTPException,
    Query,
    Request,
)
from pydantic import BaseModel
from supabase import Client

from app.core.admin_access import require_admin
from app.core.config import get_settings
from app.core.dependencies import get_db
from app.services import admin_accounts, credit_service

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/users")
def admin_list_users(
    include_unverified: bool = True,
    _: None = Depends(require_admin),
) -> list[dict[str, Any]]:
    return list(admin_accounts.profiles(get_settings(), include_unverified))


@router.post("/users/{user_id}/confirm-email", status_code=200)
def admin_confirm_user_email(user_id: str, _: None = Depends(require_admin)) -> dict[str, Any]:
    admin_accounts.confirm_email(get_settings(), user_id)
    return {"ok": True, "id": user_id}


@router.delete("/users/{user_id}", status_code=200)
def admin_delete_user(
    user_id: str,
    request: Request,
    email: Optional[str] = Query(default=None),
    expected: str | None = Header(default=None, alias="X-Expected-Email"),
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Remove only the requested identity. Deleting an absent identity is idempotent."""
    match = unquote(expected) if expected else email
    absent = admin_accounts.delete_profile(get_settings(), user_id, match)
    request.app.state.sessions.forget_user(user_id)
    # Auth deletion is irreversible. Return a distinct warning if the separate
    # balance cleanup failed, so the console never retries the account deletion.
    cleanup = True
    try:
        supabase.table("user_credits").delete().eq("user_id", user_id).execute()
    except Exception as exc:
        logger.warning("Could not clear the removed user's balance (%s)", type(exc).__name__)
        cleanup = False
    return {
        "ok": True,
        "id": user_id,
        "already_deleted": absent,
        "deleted_duplicates": 0,
        "balance_cleared": cleanup,
    }


@router.get("/users/credits")
def admin_get_user_credits(
    _: None = Depends(require_admin), supabase: Client = Depends(get_db)
) -> dict[str, int]:
    return admin_accounts.balances(supabase)


class CreditAdjustBody(BaseModel):
    action: str  # "add" | "deduct"
    amount: int  # 正整数
    note: str | None = None


@router.post("/users/{user_id}/credits/adjust")
def admin_adjust_user_credits(
    user_id: str,
    body: CreditAdjustBody,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """管理员手动增减用户积分。action='add' 增加，action='deduct' 扣除（下限 0）。"""
    if body.action not in ("add", "deduct"):
        raise HTTPException(status_code=422, detail="action must be 'add' or 'deduct'")
    if body.amount <= 0:
        raise HTTPException(status_code=422, detail="amount must be a positive integer")
    amount = body.amount if body.action == "add" else -body.amount
    result = credit_service.change(
        supabase, user_id, amount, "admin_grant", note=body.note, clamp=True
    )
    new_balance = result["balance"]
    return {"ok": True, "user_id": user_id, "balance": new_balance}
