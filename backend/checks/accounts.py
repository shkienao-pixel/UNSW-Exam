"""A local signup and a Stripe test event, neither contacts an external service."""

from __future__ import annotations

import hmac
import json
import time
from types import SimpleNamespace
from unittest.mock import patch

import httpx
from psycopg import Connection

from .database import NEW_USER, SECOND, USERS
from .scenarios import concurrently, expect, login
from .services import ADMIN, CHECKOUT_TEST_SECRET, PASSWORD, TEST_CODE


def exercise_signup(origin: str, db: Connection):
    def uses():
        return db.execute("SELECT use_count FROM invites WHERE code='CHECK2026'").fetchone()[0]

    db.execute("INSERT INTO invites(code) VALUES ('CHECK2026')")
    with httpx.Client(base_url=origin, trust_env=False, timeout=15) as user:
        email = USERS[NEW_USER]
        registration = expect(
            user.post(
                "/auth/register",
                json={"email": email, "password": PASSWORD, "invite_code": "check2026"},
            ),
            201,
        )
        assert (
            registration["status"] == "otp_sent"
            and not registration.get("access_token")
            and uses() == 0
        )
        session = expect(user.post("/auth/verify-otp", json={"email": email, "token": TEST_CODE}))
        assert uses() == 1
        renewed = expect(
            user.post("/auth/refresh", json={"refresh_token": session["refresh_token"]})
        )
        assert renewed["refresh_token"] != session["refresh_token"]
        login(user, NEW_USER)
        assert expect(user.get("/credits/balance"))["balance"] == 5 and uses() == 1
        assert db.execute(
            "SELECT count(*) FROM credit_transactions WHERE user_id=%s AND type='welcome_bonus'",
            [NEW_USER],
        ).fetchone() == (1,)
    print(
        "PASS · sign-up, delayed invite consumption, OTP, refresh and single welcome grant",
        flush=True,
    )


def exercise_checkout(origin: str, db: Connection):
    example = SimpleNamespace(id="cs_fixture_local", url="https://example.invalid/checkout")
    with httpx.Client(base_url=origin, trust_env=False, timeout=20) as user:
        login(user, NEW_USER)
        target = "http://127.0.0.1:3210/credits"
        order = {"package": "1000", "success_url": target + "?success=true", "cancel_url": target}
        with patch("stripe.checkout.Session.create", return_value=example) as create:
            assert expect(user.post("/credits/checkout", json=order))["session_id"] == example.id
            assert create.call_args.kwargs["line_items"][0]["price_data"]["unit_amount"] == 990

        def send(payment, amount=990):
            # Sign a synthetic fixture with this run's private, local test secret.
            session = {
                "object": "checkout.session",
                "id": example.id,
                "client_reference_id": NEW_USER,
                "payment_status": payment,
                "amount_total": amount,
                "currency": "aud",
                "payment_intent": "pi_local",
            }
            event = {
                "object": "event",
                "id": "evt_local",
                "type": "checkout.session.completed",
                "data": {"object": session},
            }
            payload = json.dumps(event).encode()
            timestamp = str(int(time.time()))
            signature = hmac.digest(
                CHECKOUT_TEST_SECRET.encode(), timestamp.encode() + b"." + payload, "sha256"
            ).hex()
            return user.post(
                "/credits/webhook",
                content=payload,
                headers={
                    "stripe-signature": f"t={timestamp},v1={signature}",
                    "content-type": "application/json",
                },
            )

        assert expect(send("unpaid"))["received"]
        assert send("paid", 995).status_code == 409
        assert expect(user.get("/credits/balance"))["balance"] == 5
        for response in concurrently(lambda: send("paid")):
            assert expect(response)["received"]
        assert expect(user.get("/credits/balance"))["balance"] == 1005
        order_id, status = db.execute(
            "SELECT id,status FROM credit_orders WHERE stripe_session_id=%s", [example.id]
        ).fetchone()
        assert status == "paid"
        assert (
            user.post(
                f"/admin/credit-orders/{order_id}/mark-paid", headers={"X-Admin-Secret": ADMIN}
            ).status_code
            == 409
        )
        assert db.execute(
            "SELECT amount FROM credit_transactions WHERE user_id=%s ORDER BY amount", [NEW_USER]
        ).fetchall() == [(5,), (1000,)]
    print(
        "PASS · local Stripe SDK verification, unpaid and mismatched orders, concurrency and reconciliation",
        flush=True,
    )


def exercise_removal(origin: str, db: Connection):
    path = "/admin/users/" + NEW_USER
    headers = {"X-Admin-Secret": ADMIN, "X-Expected-Email": "new-user%40example.com"}
    with httpx.Client(base_url=origin, trust_env=False, timeout=20) as user:
        login(user, NEW_USER)
        assert (
            user.delete(
                path, headers={**headers, "X-Expected-Email": "different%40example.com"}
            ).status_code
            == 409
        )
        assert expect(user.get("/auth/me"))["id"] == NEW_USER
        receipt = expect(user.delete(path, headers=headers))
        assert not receipt["already_deleted"] and receipt["balance_cleared"]
        assert user.get("/auth/me").status_code == 401
        assert expect(user.delete(path, headers=headers))["already_deleted"]
        assert db.execute(
            "SELECT count(*) FROM user_credits WHERE user_id=%s", [NEW_USER]
        ).fetchone() == (0,)
        assert db.execute("SELECT count(*) FROM auth.users").fetchone() == (3,)
    print(
        "PASS · isolated account removal, stale profile checks and session invalidation", flush=True
    )


def exercise_recovery(origin: str, mail: list):
    import secrets

    with httpx.Client(base_url=origin, trust_env=False) as user:
        email = USERS[SECOND]
        response = expect(user.post("/auth/request-reset", json={"email": "absent@example.com"}))
        assert not mail
        assert expect(user.post("/auth/request-reset", json={"email": email})) == response
        target, key = mail.pop()
        assert target == "http://127.0.0.1:3210/reset-password"
        password = secrets.token_urlsafe(28)

        def change(value):
            return user.post(
                "/auth/reset-password", json={"access_token": key, "new_password": value}
            )

        assert change(PASSWORD).status_code == 422
        expect(change(password))
        assert change(password).status_code == 401
        login = expect(user.post("/auth/login", json={"email": email, "password": password}))
        assert login["access_token"] and password not in str(login)
    print(
        "PASS · local recovery message, rejected reused password, scoped update and new sign-in",
        flush=True,
    )
