"""The identity provider owns user profiles. Scope each mutation to one explicit account."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any
from urllib.parse import quote

import httpx
from supabase import Client

from app.core.config import Settings
from app.core.exceptions import AppError


def _headers(cfg: Settings) -> dict[str, str]:
    return {
        "apikey": cfg.supabase_service_role_key,
        "Authorization": f"Bearer {cfg.supabase_service_role_key}",
    }


def _url(cfg: Settings, user_id: str = "") -> str:
    base = cfg.supabase_url.rstrip("/") + "/auth/v1/admin/users"
    if not user_id:
        return base
    if user_id in (".", "..") or not user_id.strip():
        raise AppError("Invalid user id", 422)
    return base + "/" + quote(user_id, safe="")


def profiles(cfg: Settings, include_unverified: bool = True) -> Iterator[dict[str, Any]]:
    page, size = 1, 1000
    seen = set()
    while True:
        try:
            response = httpx.get(
                _url(cfg),
                headers=_headers(cfg),
                params={"page": page, "per_page": size},
                timeout=10,
            )
            response.raise_for_status()
            data = response.json()
            users = data.get("users") if isinstance(data, dict) else data
            if not isinstance(users, list):
                raise ValueError
        except (httpx.HTTPError, ValueError):
            raise AppError("Could not load the user list.", 503) from None
        previous = len(seen)
        for row in users:
            uid = row.get("id")
            if not uid or uid in seen:
                continue
            seen.add(uid)
            if row.get("deleted_at"):
                continue
            verified = bool(row.get("email_confirmed_at"))
            if not verified and not include_unverified:
                continue
            yield {
                "id": uid,
                "email": row.get("email") or "",
                "created_at": row.get("created_at"),
                "last_sign_in_at": row.get("last_sign_in_at"),
                "email_confirmed": verified,
            }
        if not users or (len(users) < size and "next" not in response.links):
            return
        if len(seen) == previous:
            raise AppError("Could not verify user pagination.", 503)
        page += 1


def balances(db: Client) -> dict[str, int]:
    result = {}
    while True:
        start = len(result)
        rows = (
            db.table("user_credits")
            .select("user_id,balance")
            .order("user_id")
            .range(start, start + 999)
            .execute()
            .data
            or []
        )
        result.update({row["user_id"]: row["balance"] for row in rows})
        if len(rows) < 1000:
            return result
        if len(result) == start:
            raise AppError("Could not confirm account balances.", 503)


def confirm_email(cfg: Settings, user_id: str) -> None:
    try:
        response = httpx.put(
            _url(cfg, user_id), headers=_headers(cfg), json={"email_confirm": True}, timeout=10
        )
        response.raise_for_status()
        raw = response.json()
        profile = raw.get("user", raw)
        if profile.get("id") != user_id or not profile.get("email_confirmed_at"):
            raise ValueError
    except (httpx.HTTPError, ValueError, AttributeError):
        raise AppError(
            "Could not confirm the email change. Refresh before trying again.", 503
        ) from None


def delete_profile(cfg: Settings, user_id: str, expected_email: str | None = None) -> bool:
    """Return True if already absent. A previous email may only narrow the target."""
    url = _url(cfg, user_id)
    headers = _headers(cfg)
    try:
        if expected_email:
            response = httpx.get(url, headers=headers, timeout=10)
            if response.status_code == 404:
                return True
            response.raise_for_status()
            raw = response.json()
            actual = raw.get("user", raw)
            if (
                actual.get("id") != user_id
                or (actual.get("email") or "").strip().casefold()
                != expected_email.strip().casefold()
            ):
                raise AppError("ACCOUNT_CHANGED", 409)
        result = httpx.delete(
            url, headers=headers, params={"should_soft_delete": "false"}, timeout=10
        )
        result.raise_for_status()
        return False
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 404:
            return True
        raise AppError("Could not confirm account removal.", 502) from None
    except (httpx.HTTPError, ValueError, AttributeError):
        raise AppError("Could not confirm account removal.", 503) from None
