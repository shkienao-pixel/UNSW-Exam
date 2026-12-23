"""Checkout creation and verified Stripe event reconciliation.

Fulfillment reference: https://docs.stripe.com/checkout/fulfillment
Both webhook retries and the console settle the same local order in PostgreSQL.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import urlsplit

import stripe
from fastapi import HTTPException
from supabase import Client

from app.core.config import Settings
from app.services.credit_service import receipt

PACKAGES: dict[str, tuple[int, int, str]] = {
    "1000": (1000, 990, "1,000 Credits"),
    "3000": (3000, 2490, "3,000 Credits"),
    "7000": (7000, 4990, "7,000 Credits"),
}


def _validate_destination(url: str, settings: Settings) -> None:
    try:
        parsed = urlsplit(url)
        origin = parsed.scheme + "://" + parsed.netloc
        valid = origin in {s.rstrip("/") for s in settings.cors_origins_list}
        if settings.app_env == "development" and parsed.hostname in {"localhost", "127.0.0.1"}:
            valid = parsed.scheme in {"http", "https"}
        if not valid or parsed.username or parsed.password or "\\" in url:
            raise ValueError
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Invalid checkout return URL") from exc


def start_checkout(
    db: Client, settings: Settings, user_id: str, package: str, success_url: str, cancel_url: str
) -> dict[str, str]:
    if not settings.stripe_secret_key or not settings.stripe_webhook_secret:
        raise HTTPException(status_code=503, detail="Payment not configured")
    if package not in PACKAGES:
        raise HTTPException(status_code=422, detail="Unknown credit package")
    for url in (success_url, cancel_url):
        _validate_destination(url, settings)
    credits, price, label = PACKAGES[package]
    session = stripe.checkout.Session.create(
        api_key=settings.stripe_secret_key,
        payment_method_types=["card", "alipay", "wechat_pay"],
        payment_method_options={"wechat_pay": {"client": "web"}},
        line_items=[
            {
                "price_data": {
                    "currency": "aud",
                    "unit_amount": price,
                    "product_data": {"name": "ExamMaster " + label},
                },
                "quantity": 1,
            }
        ],
        mode="payment",
        success_url=success_url,
        cancel_url=cancel_url,
        client_reference_id=user_id,
        metadata={"user_id": user_id, "package": package, "credits": str(credits)},
    )
    if not session.url or not session.id:
        raise HTTPException(status_code=502, detail="Checkout unavailable")
    db.table("credit_orders").insert(
        {
            "user_id": user_id,
            "stripe_session_id": session.id,
            "credits_amount": credits,
            "price_cents": price,
            "currency": "aud",
            "status": "pending",
        }
    ).execute()
    return {"checkout_url": session.url, "session_id": session.id}


def accepted_payment(payload: bytes, signature: str, secret: str) -> dict | None:
    """Authenticate the unmodified bytes and accept only a confirmed payment."""
    if not secret:
        raise HTTPException(status_code=503, detail="Webhook not configured")
    try:
        event = stripe.Webhook.construct_event(payload, signature, secret)
    except (ValueError, stripe.SignatureVerificationError) as exc:
        raise HTTPException(status_code=400, detail="Invalid webhook") from exc
    if event["type"] not in {
        "checkout.session.completed",
        "checkout.session.async_payment_succeeded",
    }:
        return None
    obj = event["data"]["object"]
    # stripe-python 17 objects have to_dict() but no dict.get().
    session = obj.to_dict() if hasattr(obj, "to_dict") else obj
    if session.get("payment_status") != "paid":
        return None
    user_id = session.get("client_reference_id") or (session.get("metadata") or {}).get("user_id")
    if (
        not user_id
        or not session.get("id")
        or not session.get("currency")
        or not isinstance(session.get("amount_total"), int)
    ):
        raise HTTPException(status_code=400, detail="Incomplete payment confirmation")
    return {
        "p_session_id": session["id"],
        "p_user_id": user_id,
        "p_amount_total": session["amount_total"],
        "p_currency": session["currency"],
        "p_payment_intent": session.get("payment_intent"),
    }


def settle(db: Client, params: dict[str, Any]) -> dict:
    result = receipt(db, "settle_credit_order", params)
    manual = "p_order_id" in params
    if not result["ok"]:
        if result.get("code") == "missing":
            raise HTTPException(status_code=404 if manual else 503, detail="Order not found")
        raise HTTPException(status_code=409, detail="Order details or status do not match")
    if manual and result.get("duplicate"):
        raise HTTPException(status_code=409, detail="Order already paid")
    if not result.get("order_id") or not isinstance(result.get("credits_granted"), int):
        raise HTTPException(status_code=503, detail="Missing settlement receipt")
    return {
        "ok": True,
        "order_id": result["order_id"],
        "credits_granted": result["credits_granted"],
    }
