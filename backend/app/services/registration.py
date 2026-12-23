"""Bind invitations privately and activate confirmed accounts once, including on retry."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from supabase import Client

from app.core.config import Settings
from app.core.exceptions import AppError, AuthError, ForbiddenError


def is_preview(email: str, settings: Settings) -> bool:
    return bool(
        settings.guest_email and email.strip().casefold() == settings.guest_email.strip().casefold()
    )


def validate_invite(supabase: Client, code: str) -> dict[str, Any]:
    """Validate an invite code without consuming it."""
    try:
        row = (
            supabase.table("invites")
            .select("id,use_count,max_uses,expires_at")
            .eq("code", code.strip().upper())
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise AppError("Could not verify invite code.", 503) from exc

    if not row.data:
        raise AuthError("Invalid invite code.")

    invite = row.data[0]

    if invite["use_count"] >= invite["max_uses"]:
        raise AuthError("Invite code has already been used.")

    if invite.get("expires_at"):
        expires = datetime.fromisoformat(invite["expires_at"].replace("Z", "+00:00"))
        if datetime.now(timezone.utc) >= expires:
            raise AuthError("Invite code expired.")

    return invite


def bind(db: Client, user_id: str, email: str, invite_id: str) -> None:
    try:
        db.rpc(
            "record_registration",
            {"p_user_id": user_id, "p_email": email, "p_invite_id": invite_id},
        ).execute()
    except Exception as exc:
        raise AppError("REGISTRATION_PENDING", 503) from exc


def activate(db: Client, user_id: str, code: str | None = None) -> None:
    try:
        result = (
            db.rpc("activate_registration", {"p_user_id": user_id, "p_invite_code": code or None})
            .execute()
            .data
        )
    except Exception as exc:
        raise AppError("ACTIVATION_UNAVAILABLE", 503) from exc
    if not isinstance(result, dict):
        raise AppError("ACTIVATION_UNAVAILABLE", 503)
    if result.get("ok") is True:
        return
    if result.get("code") == "invite_required":
        raise ForbiddenError("INVITE_REQUIRED")
    if result.get("code") == "unverified":
        raise AuthError("Email not verified.")
    raise AppError("ACTIVATION_UNAVAILABLE", 503)
