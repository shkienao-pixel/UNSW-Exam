"""Identity flows against local providers. No real user, network or billable operation."""

from __future__ import annotations

import json
import time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient
from supabase import SupabaseAuthClient

from app.core.config import get_settings
from app.core.dependencies import get_db
from app.core.exceptions import AuthError, ForbiddenError
from app.core.sessions import SessionCache, resolve_user
from app.core.supabase_client import get_auth_client
from app.main import create_app

SECRET = "fixture-secret-for-local-session-verification"
USER_ID = "fe0a51e3-8c9d-41b3-b897-a1307bd441ac"
EMAIL = "reader@example.org"


def token(user=USER_ID, ttl=300):
    return jwt.encode(
        {"sub": user, "email": EMAIL, "role": "authenticated", "exp": int(time.time()) + ttl},
        SECRET,
        algorithm="HS256",
    )


def settings(**extra):
    return get_settings().model_copy(
        update={
            "jwt_secret": SECRET,
            "guest_email": EMAIL,
            "guest_password": "guest-password",
            "generation_worker_enabled": False,
            **extra,
        }
    )


def test_cache_stops_at_verified_expiry_and_forgets_all_sessions_for_user():
    db = MagicMock()
    db.auth.get_user.return_value.user = SimpleNamespace(id=USER_ID, email=EMAIL)
    now = time.time()
    cache = SessionCache(clock=lambda: now)
    value = token(ttl=10)
    user = resolve_user(db, value, settings(), cache)
    assert user == {"id": USER_ID, "email": EMAIL, "is_guest": True}
    user["id"] = "must-not-leak"
    assert cache.lookup(value)["id"] == USER_ID
    now += 12
    assert cache.lookup(value) is None
    value = token(ttl=600)
    resolve_user(db, value, settings(), cache)
    cache.forget_user(USER_ID)
    assert cache.lookup(value) is None
    assert db.auth.get_user.call_count == 2


def test_offline_validation_only_for_transport_failures():
    db = MagicMock()
    cache = SessionCache()
    db.auth.get_user.side_effect = httpx.ReadTimeout("offline")
    assert resolve_user(db, token(), settings(), cache)["id"] == USER_ID
    with pytest.raises(AuthError):
        resolve_user(db, token(ttl=-20), settings(), cache)
    with pytest.raises(AuthError):
        resolve_user(db, token(ttl=150), settings(jwt_secret=""), cache)
    db.auth.get_user.side_effect = ValueError("provider denied this session")
    with pytest.raises(AuthError, match="Invalid or expired"):
        resolve_user(db, token(ttl=100), settings(), cache)


def test_registration_login_and_refresh_use_isolated_public_clients():
    cfg = settings()
    db = MagicMock()
    db.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        {"id": 3, "code": "DEMO", "use_count": 0, "max_uses": 2}
    ]
    db.rpc.return_value.execute.return_value.data = {"ok": True}
    instance = create_app(cfg)
    instance.dependency_overrides[get_db] = lambda: db
    requests = []
    clients = []
    user = {
        "id": USER_ID,
        "aud": "authenticated",
        "email": EMAIL,
        "created_at": "2026-01-01T00:00:00+00:00",
        "app_metadata": {},
        "user_metadata": {"invite_id": "untrusted"},
    }
    session = {
        "access_token": token(),
        "token_type": "bearer",
        "refresh_token": "fixture-refresh",
        "expires_in": 3600,
        "user": user,
    }

    def send(req: httpx.Request) -> httpx.Response:
        assert req.headers["apikey"] == cfg.supabase_anon_key
        assert cfg.supabase_service_role_key not in req.headers.get("authorization", "")
        requests.append((req.url.path, json.loads(req.content)))
        data = user if req.url.path.endswith("signup") else session
        return httpx.Response(200, json=data)

    def factory(**kwargs):
        http = httpx.Client(transport=httpx.MockTransport(send))
        clients.append(http)
        return SupabaseAuthClient(http_client=http, **kwargs)

    credentials = {"email": EMAIL, "password": "example-password"}
    with (
        patch("app.core.supabase_client.SupabaseAuthClient", side_effect=factory),
        TestClient(instance) as client,
    ):
        signup = client.post("/auth/register", json={**credentials, "invite_code": "demo"})
        assert signup.status_code == 201 and signup.json()["status"] == "otp_sent"
        db.rpc.assert_called_once_with(
            "record_registration", {"p_user_id": USER_ID, "p_email": EMAIL, "p_invite_id": "3"}
        )
        db.rpc.reset_mock()
        verified = client.post("/auth/verify-otp", json={"email": EMAIL, "token": "12345678"})
        assert verified.status_code == 200, verified.text
        db.rpc.assert_called_once_with(
            "activate_registration", {"p_user_id": USER_ID, "p_invite_code": None}
        )
        assert client.post("/auth/login", json=credentials).status_code == 200
        assert client.post("/auth/guest-token").status_code == 200
        refresh = client.post("/auth/refresh", json={"refresh_token": "fixture-refresh"})
        assert refresh.json()["access_token"] == session["access_token"]
    assert len(clients) == 5 and all(c.is_closed for c in clients)
    assert not requests[0][1].get("data", {}).get("invite_id")
    assert requests[1][1]["token"] == "12345678"
    assert not db.auth.method_calls


def test_logout_evicts_identity_even_when_provider_is_unreachable():
    instance = create_app(settings())
    db = MagicMock()
    db.auth.get_user.return_value.user = SimpleNamespace(id=USER_ID, email=EMAIL)
    instance.dependency_overrides[get_db] = lambda: db
    access = token()
    with (
        TestClient(instance) as client,
        patch("app.routers.auth.httpx.post", side_effect=httpx.ConnectError("offline")),
    ):
        result = client.post("/auth/logout", headers={"Authorization": "Bearer " + access})
    assert result.status_code == 204
    assert instance.state.sessions.lookup(access) is None


def test_otp_success_can_resume_after_outage_or_exhausted_invite():
    db, auth = MagicMock(), MagicMock()
    instance = create_app(settings(guest_email="guest@example.org"))
    instance.dependency_overrides[get_db] = lambda: db
    instance.dependency_overrides[get_auth_client] = lambda: auth
    session = SimpleNamespace(
        user=SimpleNamespace(id=USER_ID, email=EMAIL),
        access_token=token(),
        refresh_token="ref",
        expires_in=3600,
    )
    for call in (auth.verify_otp, auth.sign_in_with_password, auth.refresh_session):
        call.return_value.session = session
    db.rpc.return_value.execute.side_effect = [
        TimeoutError(),
        SimpleNamespace(data={"ok": False, "code": "invite_required"}),
        SimpleNamespace(data={"ok": False, "code": "invite_required"}),
        SimpleNamespace(data={"ok": True}),
    ]
    credentials = {"email": EMAIL, "password": "example-password"}
    with TestClient(instance) as client:
        response = client.post("/auth/verify-otp", json={"email": EMAIL, "token": "12345678"})
        assert response.status_code == 503 and "access_token" not in response.json()
        assert response.json()["detail"] == "ACTIVATION_UNAVAILABLE"
        for endpoint, payload in (
            ("login", credentials),
            ("refresh", {"refresh_token": "fixture-refresh"}),
        ):
            response = client.post("/auth/" + endpoint, json=payload)
            assert response.status_code == 403 and response.json()["detail"] == "INVITE_REQUIRED"
            assert "access_token" not in response.json()
        activated = client.post("/auth/login", json={**credentials, "invite_code": "SECOND"})
        assert (
            activated.status_code == 200
            and activated.json()["access_token"] == session.access_token
        )
        db.rpc.assert_called_with(
            "activate_registration", {"p_user_id": USER_ID, "p_invite_code": "SECOND"}
        )
        auth.sign_in_with_password.assert_called_with(credentials)
        db.auth.admin.delete_user.assert_not_called()
        auth.admin.delete_user.assert_not_called()


def test_direct_auth_session_needs_server_activation_and_denials_are_not_cached():
    cfg = settings(guest_email="guest@example.org")
    cache, db, access = SessionCache(), MagicMock(), token()
    db.auth.get_user.return_value.user = SimpleNamespace(
        id=USER_ID, email=EMAIL, user_metadata={"is_guest": True, "invite_id": "3"}
    )
    db.rpc.return_value.execute.return_value.data = {"ok": False, "code": "invite_required"}
    with pytest.raises(ForbiddenError):
        resolve_user(db, access, cfg, cache)
    assert cache.lookup(access) is None
    db.rpc.return_value.execute.return_value.data = {"ok": True}
    assert resolve_user(db, access, cfg, cache) == {
        "id": USER_ID,
        "email": EMAIL,
        "is_guest": False,
    }
    assert cache.lookup(access)["is_guest"] is False
    assert db.rpc.call_count == 2


def test_reset_redirect_uses_configured_site_without_disclosing_recovery_status():
    app = create_app(settings(frontend_url="https://example.org/"))
    with (
        TestClient(app) as client,
        patch("app.routers.auth.httpx.post", side_effect=TimeoutError()) as recover,
    ):
        response = client.post("/auth/request-reset", json={"email": EMAIL})
    assert response.status_code == 200 and EMAIL not in response.text
    assert recover.call_args.kwargs["params"] == {
        "redirect_to": "https://example.org/reset-password"
    }


def test_refresh_provider_outage_keeps_the_session_recoverable():
    auth = MagicMock()
    auth.refresh_session.side_effect = [httpx.ConnectError("unavailable"), ValueError("expired")]
    app = create_app(settings())
    app.dependency_overrides[get_auth_client] = lambda: auth
    app.dependency_overrides[get_db] = lambda: MagicMock()
    with TestClient(app) as client:
        for status in [503, 401]:
            response = client.post("/auth/refresh", json={"refresh_token": "fixture"})
            assert response.status_code == status
            assert "fixture" not in response.text


def recovery_token():
    return jwt.encode(
        {"sub": USER_ID, "amr": [{"method": "recovery"}], "exp": int(time.time()) + 300},
        SECRET,
        algorithm="HS256",
    )


def test_password_recovery_uses_only_the_owners_session_and_expires_local_identity():
    cfg = settings()
    app = create_app(cfg)
    key = recovery_token()
    with (
        TestClient(app) as client,
        patch(
            "app.routers.auth.httpx.put", return_value=httpx.Response(200, json={"id": USER_ID})
        ) as put,
        patch.object(app.state.sessions, "forget_user") as forget,
    ):
        for ordinary in [token(), "unknown"]:
            response = client.post(
                "/auth/reset-password",
                json={"access_token": ordinary, "new_password": "example-password"},
            )
            assert response.status_code == 401
        put.assert_not_called()
        response = client.post(
            "/auth/reset-password", json={"access_token": key, "new_password": "example-password"}
        )
    assert response.status_code == 200 and key not in response.text
    assert put.call_args.args[0] == cfg.supabase_url + "/auth/v1/user"
    assert put.call_args.kwargs["headers"] == {
        "apikey": cfg.supabase_anon_key,
        "Authorization": "Bearer " + key,
    }
    forget.assert_called_once_with(USER_ID)


@pytest.mark.parametrize(
    "result,status",
    [
        (httpx.Response(401, json={"detail": "private"}), 401),
        (httpx.Response(403, json={}), 401),
        (httpx.Response(422, json={"message": "private"}), 422),
        (httpx.Response(429, json={}), 429),
        (httpx.Response(200, json={}), 503),
        (httpx.Response(502, text="private"), 503),
        (httpx.ConnectTimeout("private"), 503),
    ],
)
def test_unconfirmed_recovery_never_shows_success_or_retries(result, status):
    api = create_app(settings())
    with (
        TestClient(api) as client,
        patch("app.routers.auth.httpx.put", side_effect=[result]) as put,
    ):
        response = client.post(
            "/auth/reset-password",
            json={"access_token": recovery_token(), "new_password": "example-password"},
        )
    assert response.status_code == status and put.call_count == 1
    assert "private" not in response.text and "example-password" not in response.text


@pytest.mark.parametrize("guest,scope", [(True, "local"), (False, "global")])
def test_signing_out_one_guest_keeps_other_visitors_sessions(guest, scope):
    cfg = settings()
    instance = create_app(cfg)
    instance.dependency_overrides[get_db] = lambda: MagicMock()
    identity = {"id": USER_ID, "email": EMAIL, "is_guest": guest}
    first, second = token(ttl=300), token(ttl=600)
    with TestClient(instance) as client, patch("app.routers.auth.httpx.post") as remote:
        cache = instance.state.sessions
        for session in (first, second):
            cache.remember(session, identity)
        result = client.post("/auth/logout", headers={"Authorization": "Bearer " + first})
        assert result.status_code == 204
        assert remote.call_args.args[0] == f"{cfg.supabase_url}/auth/v1/logout?scope={scope}"
        assert remote.call_args.kwargs["headers"]["Authorization"] == "Bearer " + first
        assert cache.lookup(first) is None
        assert cache.lookup(second) == (identity if guest else None)
