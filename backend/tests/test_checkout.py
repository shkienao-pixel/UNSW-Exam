"""HTTP payment flows with the real Stripe object model and simulated confirmations."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
import stripe
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.dependencies import get_current_user, get_db
from app.main import create_app
from app.services import checkout


@pytest.fixture
def billing():
    cfg = get_settings().model_copy(
        update={
            "admin_secret": "local-only",
            "stripe_secret_key": "fixture-key",
            "stripe_webhook_secret": "fixture-webhook",
            "cors_origins": "https://exammaster.tech",
            "generation_worker_enabled": False,
        }
    )
    instance = create_app(cfg)
    db = MagicMock()
    instance.dependency_overrides[get_db] = lambda: db
    instance.dependency_overrides[get_current_user] = lambda: {"id": "user"}
    with (
        patch("app.routers.credits.get_settings", return_value=cfg),
        TestClient(instance) as client,
    ):
        yield client, db


def event(kind="checkout.session.completed", status="paid"):
    return stripe.Event.construct_from(
        {
            "type": kind,
            "id": "evt_fixture",
            "data": {
                "object": {
                    "object": "checkout.session",
                    "id": "cs_fixture",
                    "client_reference_id": "user",
                    "payment_status": status,
                    "amount_total": 990,
                    "currency": "aud",
                    "payment_intent": "pi_fixture",
                    "metadata": {"credits": "1000"},
                }
            },
        },
        None,
    )


def test_only_verified_confirmations_are_accepted(billing):
    client, db = billing
    assert client.post("/credits/webhook", json={}).status_code == 400
    with patch(
        "app.routers.credits.get_settings", return_value=SimpleNamespace(stripe_webhook_secret="")
    ):
        assert client.post("/credits/webhook", json={}).status_code == 503
    db.rpc.assert_not_called()


@pytest.mark.parametrize(
    "kind", ["checkout.session.completed", "checkout.session.async_payment_succeeded"]
)
def test_checkout_fulfillment_uses_local_order_not_metadata_and_allows_retry(billing, kind):
    client, db = billing
    db.rpc.return_value.execute.return_value.data = {
        "ok": True,
        "order_id": "local-order",
        "credits_granted": 1000,
    }
    with patch("stripe.Webhook.construct_event", return_value=event(kind)) as verify:
        response = client.post(
            "/credits/webhook", content=b"unchanged bytes", headers={"stripe-signature": "fixture"}
        )
    verify.assert_called_once_with(b"unchanged bytes", "fixture", "fixture-webhook")
    assert response.json() == {"received": True}
    db.rpc.assert_called_once_with(
        "settle_credit_order",
        {
            "p_user_id": "user",
            "p_session_id": "cs_fixture",
            "p_amount_total": 990,
            "p_currency": "aud",
            "p_payment_intent": "pi_fixture",
        },
    )
    db.rpc.return_value.execute.return_value.data = {
        "ok": True,
        "duplicate": True,
        "order_id": "local-order",
        "credits_granted": 0,
    }
    with patch("stripe.Webhook.construct_event", return_value=event(kind)):
        assert client.post("/credits/webhook", content=b"event").status_code == 200


def test_unpaid_and_unrelated_events_do_not_write(billing):
    client, db = billing
    for obj in (event(status="unpaid"), event("customer.created")):
        with patch("stripe.Webhook.construct_event", return_value=obj):
            assert client.post("/credits/webhook", content=b"event").status_code == 200
    db.rpc.assert_not_called()


@pytest.mark.parametrize(
    "result,status",
    [
        ({"ok": False, "code": "missing"}, 404),
        ({"ok": True, "duplicate": True, "order_id": "local", "credits_granted": 0}, 409),
        ({"ok": True, "order_id": "local", "credits_granted": 1000}, 200),
        (None, 503),
    ],
)
def test_manual_reconciliation_uses_the_same_transaction(billing, result, status):
    client, db = billing
    db.rpc.return_value.execute.return_value.data = result
    r = client.post(
        "/admin/credit-orders/local/mark-paid", headers={"X-Admin-Secret": "local-only"}
    )
    assert r.status_code == status
    db.rpc.assert_called_once_with("settle_credit_order", {"p_order_id": "local"})
    db.table.assert_not_called()


def test_checkout_preserves_prices_and_permitted_return_urls(billing):
    client, db = billing
    back = "https://exammaster.tech/credits"
    body = {
        "success_url": back + "?pay=success",
        "cancel_url": back + "?pay=cancel",
        "package": "1000",
    }
    with patch(
        "stripe.checkout.Session.create",
        return_value=SimpleNamespace(id="cs_fixture", url="https://checkout.stripe.com/example"),
    ) as create:
        assert (
            client.post(
                "/credits/checkout", json={**body, "cancel_url": "https://invalid.example"}
            ).status_code
            == 422
        )
        create.assert_not_called()
        for key, (credits, price, _) in checkout.PACKAGES.items():
            assert (
                client.post("/credits/checkout", json={**body, "package": key}).status_code == 200
            )
            args = create.call_args.kwargs
            assert args["line_items"][0]["price_data"]["unit_amount"] == price
            assert args["metadata"]["credits"] == str(credits)
            assert db.table.return_value.insert.call_args.args[0]["status"] == "pending"


def test_low_balance_and_uncertain_writes_never_retry_a_deduction(billing):
    client, db = billing
    db.rpc.return_value.execute.return_value.data = {
        "ok": False,
        "code": "insufficient",
        "balance": 5,
        "required": 20,
    }
    result = client.post("/credits/deduct", json={"type_": "gen_ask"})
    assert (
        result.status_code == 402
        and result.json()["required"] == 20
        and result.json()["balance"] == 5
    )
    db.rpc.return_value.execute.side_effect = TimeoutError
    assert client.post("/credits/deduct", json={"type_": "gen_ask"}).status_code == 503
    assert db.rpc.call_count == 2
    db.table.assert_not_called()
