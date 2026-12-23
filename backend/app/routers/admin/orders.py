"""Administration for orders."""

from __future__ import annotations

from typing import Any

from fastapi import (
    APIRouter,
    Depends,
)
from supabase import Client

from app.core.admin_access import require_admin
from app.core.config import get_settings
from app.core.dependencies import get_db
from app.core.exceptions import AppError
from app.services import admin_accounts, checkout

router = APIRouter()


@router.get("/credit-orders")
def admin_list_credit_orders(
    status: str | None = None,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """返回所有充值订单，含用户邮箱。可按 status 筛选（pending / paid）。"""
    q = (
        supabase.table("credit_orders")
        .select(
            "id, user_id, credits_amount, price_cents, currency, status, "
            "stripe_session_id, stripe_payment_intent, created_at, paid_at"
        )
        .order("created_at", desc=True)
        .limit(500)
    )

    if status:
        q = q.eq("status", status)

    orders = q.execute().data or []
    if not orders:
        return []

    targets = {row["user_id"] for row in orders if row.get("user_id")}
    email_map = {}
    try:
        for profile in admin_accounts.profiles(get_settings()):
            if profile["id"] in targets:
                email_map[profile["id"]] = profile["email"]
            if len(email_map) == len(targets):
                break
    except AppError:
        # Billing and order IDs remain available during an identity service outage.
        pass

    for o in orders:
        o["user_email"] = email_map.get(o["user_id"], "")

    return orders


@router.post("/credit-orders/{order_id}/mark-paid")
def admin_mark_order_paid(
    order_id: str,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """手动将订单标记为已付款并补发积分（webhook 漏发时使用）。"""
    return checkout.settle(supabase, {"p_order_id": order_id})
