"""Separate database authority from short-lived user sign-in sessions."""

from __future__ import annotations

import threading
import time
from collections.abc import Iterator

from fastapi import Request
from supabase import Client, ClientOptions, SupabaseAuthClient, create_client

from app.core.config import Settings, get_settings

_client: Client | None = None
_created_at = 0.0
_lock = threading.Lock()
_TTL = 45 * 60


def _build_client() -> Client:
    cfg = get_settings()
    return create_client(
        cfg.supabase_url,
        cfg.supabase_service_role_key,
        options=ClientOptions(
            persist_session=False,
            auto_refresh_token=False,
            storage_client_timeout=120,
        ),
    )


def get_supabase() -> Client:
    """Process-scoped database, storage and admin client. Never sign a user in here."""
    global _client, _created_at
    with _lock:
        now = time.monotonic()
        if _client is None or now - _created_at > _TTL:
            _client = _build_client()
            _created_at = now
        return _client


def get_auth_client(request: Request) -> Iterator[SupabaseAuthClient]:
    """Session changes must never reach the service-role PostgREST or storage clients."""
    cfg: Settings = request.app.state.settings
    key = cfg.supabase_anon_key
    with SupabaseAuthClient(
        url=cfg.supabase_url.rstrip("/") + "/auth/v1",
        headers={"apikey": key, "Authorization": f"Bearer {key}"},
        auto_refresh_token=False,
        persist_session=False,
        flow_type="pkce",
    ) as auth:
        yield auth
