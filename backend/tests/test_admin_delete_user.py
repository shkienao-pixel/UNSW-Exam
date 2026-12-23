"""Tests for admin delete-user behavior."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import httpx
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.dependencies import get_db
from app.main import create_app

app = create_app(get_settings().model_copy(update={"admin_secret": "secret-1"}))
client = TestClient(app, raise_server_exceptions=False)


def override_db() -> MagicMock:
    return MagicMock()


def test_admin_delete_user_404_treated_as_already_deleted():
    fake_settings = SimpleNamespace(
        supabase_url="https://test.supabase.co",
        supabase_service_role_key="service-key",
        admin_secrets_set={"secret-1"},
    )

    req = httpx.Request("DELETE", "https://test.supabase.co/auth/v1/admin/users/u1")
    resp = httpx.Response(404, request=req, text='{"message":"Not Found"}')
    not_found = httpx.HTTPStatusError("Not Found", request=req, response=resp)

    app.dependency_overrides[get_db] = override_db
    try:
        with (
            patch("app.routers.admin.users.get_settings", return_value=fake_settings),
            patch("httpx.delete", side_effect=not_found),
        ):
            r = client.delete("/admin/users/u1", headers={"X-Admin-Secret": "secret-1"})

        assert r.status_code == 200
        body = r.json()
        assert body["ok"] is True
        assert body["id"] == "u1"
        assert body["already_deleted"] is True
    finally:
        app.dependency_overrides.pop(get_db, None)


def resource(status=200, **data):
    return httpx.Response(
        status, json=data, request=httpx.Request("GET", "https://example.invalid/auth")
    )


def test_admin_delete_is_limited_to_the_confirmed_id_and_expires_cached_sessions():
    app.dependency_overrides[get_db] = override_db
    try:
        with (
            patch(
                "httpx.get", return_value=resource(id="chosen", email="same@example.com")
            ) as lookup,
            patch("httpx.delete", return_value=resource()) as remove,
            patch.object(app.state.sessions, "forget_user") as forget,
        ):
            result = client.delete(
                "/admin/users/chosen",
                headers={"X-Admin-Secret": "secret-1", "X-Expected-Email": "same%40example.com"},
            )
        assert result.status_code == 200 and result.json()["deleted_duplicates"] == 0
        assert lookup.call_count == remove.call_count == 1
        assert remove.call_args.args[0].endswith("/users/chosen")
        forget.assert_called_once_with("chosen")
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_stale_email_or_unconfirmed_target_never_deletes_another_profile():
    app.dependency_overrides[get_db] = override_db
    try:
        with (
            patch(
                "httpx.get",
                side_effect=[
                    resource(id="current", email="new@example.com"),
                    resource(404),
                    httpx.ReadTimeout("offline"),
                ],
            ),
            patch("httpx.delete") as remove,
        ):
            for status in (409, 200, 503):
                result = client.delete(
                    "/admin/users/current?email=prior%40example.com",
                    headers={"X-Admin-Secret": "secret-1"},
                )
                assert result.status_code == status
                if status == 200:
                    assert result.json()["already_deleted"]
        remove.assert_not_called()
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_paginated_profiles_omit_phones_and_deleted_accounts():
    from app.services.admin_accounts import profiles

    one = resource(
        users=[
            {
                "id": "1",
                "email": "one@example.com",
                "phone": "private",
                "email_confirmed_at": "2026-01-01",
            }
        ]
    )
    one.headers["Link"] = '<https://example.invalid/unused>; rel="next"'
    two = resource(users=[{"id": "1"}, {"id": "2", "deleted_at": "2026-01-02"}, {"id": "3"}])
    with patch("httpx.get", side_effect=[one, two]) as read:
        records = list(profiles(get_settings()))
    assert [row["id"] for row in records] == ["1", "3"] and records[-1]["email"] == ""
    assert "phone" not in records[0] and read.call_args.kwargs["params"]["page"] == 2
    assert read.call_args.args[0].endswith("/auth/v1/admin/users")


def test_large_account_lists_do_not_show_zero_after_the_first_thousand():
    from app.services.admin_accounts import balances

    db = MagicMock()
    pages = db.table().select().order().range
    pages.return_value.execute.side_effect = [
        SimpleNamespace(data=[{"user_id": str(i), "balance": i * 10} for i in range(1000)]),
        SimpleNamespace(data=[{"user_id": "last", "balance": 72}]),
    ]
    result = balances(db)
    assert len(result) == 1001 and result["last"] == 72
    assert pages.call_args.args == (1000, 1999)
