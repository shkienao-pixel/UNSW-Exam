"""Provider credentials, preferring the administrator's active key over environment settings."""

from __future__ import annotations

import logging
import threading
import time
from typing import Any, Literal

from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import AppError, NotFoundError
from app.services.key_encryption import CredentialUnavailable, decrypt, encrypt

logger = logging.getLogger(__name__)
PROVIDERS = frozenset(("openai", "gemini", "deepseek"))
_cache: dict[str, tuple[str, float]] = {}
_lock = threading.Lock()
_revision = 0
_CACHE_TTL = 60.0


def get_api_key(provider: str, supabase: Client | None = None) -> str | None:
    if provider not in PROVIDERS:
        return None
    if supabase is None:
        return _fetch_from_env(provider)
    now = time.monotonic()
    with _lock:
        cached = _cache.get(provider)
        if cached and cached[1] > now:
            return cached[0]
        revision = _revision
    key = _fetch_from_db(provider, supabase) or _fetch_from_env(provider)
    if key:
        # A read can finish after a rotation. Never repopulate the cache with its older value.
        with _lock:
            if _revision == revision:
                _cache[provider] = (key, now + _CACHE_TTL)
    return key or None


def invalidate_cache(provider: str | None = None) -> None:
    global _revision
    with _lock:
        _revision += 1
        if provider:
            _cache.pop(provider, None)
        else:
            _cache.clear()


def _fetch_from_db(provider: str, supabase: Client) -> str | None:
    try:
        rows = (
            supabase.table("api_keys")
            .select("api_key")
            .eq("provider", provider)
            .eq("is_active", True)
            .order("updated_at", desc=True)
            .limit(1)
            .execute()
            .data
        )
        if rows:
            return decrypt(rows[0]["api_key"])
    except CredentialUnavailable:
        logger.warning("Could not open the stored %s credential", provider)
    except Exception as exc:
        logger.warning("Provider key lookup failed for %s (%s)", provider, type(exc).__name__)
    return None


def _fetch_from_env(provider: str) -> str | None:
    cfg = get_settings()
    return {
        "openai": cfg.openai_api_key,
        "gemini": cfg.gemini_api_key,
        "deepseek": cfg.deepseek_api_key,
    }.get(provider) or None


def list_keys(db: Client) -> list[dict[str, Any]]:
    try:
        rows = (
            db.table("api_keys")
            .select("id,provider,label,is_active,created_at,updated_at")
            .order("provider")
            .order("updated_at", desc=True)
            .execute()
            .data
        )
    except Exception:
        raise AppError("Could not load API keys. Try refreshing.", 503) from None
    return [
        {
            "id": row["id"],
            "provider": row["provider"],
            "label": row.get("label") or row["provider"],
            "is_active": row["is_active"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }
        for row in rows or []
    ]


def manage_key(
    db: Client,
    action: Literal["add", "activate", "delete"],
    *,
    key_id: int | None = None,
    provider: str | None = None,
    credential: str = "",
    label: str | None = None,
) -> dict[str, Any]:
    params: dict[str, Any] = {"p_action": action, "p_key_id": key_id}
    if action == "add":
        if provider not in PROVIDERS:
            raise AppError("provider must be one of: " + ", ".join(sorted(PROVIDERS)))
        plain = credential.strip()
        if not plain:
            raise AppError("api_key must not be empty")
        if label and plain in label:
            raise AppError("KEY_LABEL_CONTAINS_CREDENTIAL")
        try:
            sealed = encrypt(plain)
        except CredentialUnavailable:
            raise AppError("KEY_ENCRYPTION_REQUIRED", 503) from None
        params.update(p_provider=provider, p_label=label, p_value=sealed)
    try:
        result = db.rpc("manage_provider_key", params).execute().data
    except Exception:
        # If the acknowledgement is lost, the transaction may already have committed.
        raise AppError("KEY_CHANGE_UNCONFIRMED", 503) from None
    finally:
        invalidate_cache(provider if action == "add" else None)
    if isinstance(result, dict) and result.get("code") == "missing":
        raise NotFoundError("API key")
    if not (
        isinstance(result, dict)
        and result.get("ok") is True
        and result.get("provider") in PROVIDERS
        and isinstance(result.get("id"), int)
        and (key_id is None or key_id == result["id"])
    ):
        raise AppError("KEY_CHANGE_UNCONFIRMED", 503)
    if action == "add":
        return {name: result[name] for name in ("id", "provider", "label", "is_active")}
    field = "activated_id" if action == "activate" else "deleted_id"
    return {"ok": True, field: result["id"], "provider": result["provider"]}
