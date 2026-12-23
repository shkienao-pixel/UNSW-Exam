"""FastAPI dependencies used by authenticated course and account routes."""

from __future__ import annotations

from typing import Any

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from supabase import Client

from app.core.exceptions import AuthError, ForbiddenError
from app.core.sessions import resolve_user
from app.core.supabase_client import get_supabase

_bearer = HTTPBearer(auto_error=False)


def get_db() -> Client:
    return get_supabase()


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    if not credentials:
        raise AuthError("Missing Authorization header")
    state = request.app.state
    return resolve_user(supabase, credentials.credentials, state.settings, state.sessions)


def require_member(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """The shared preview account may read examples, never persist personal work."""
    if current_user.get("is_guest"):
        raise ForbiddenError("演示账号不支持该功能，请注册正式账号")
    return current_user
