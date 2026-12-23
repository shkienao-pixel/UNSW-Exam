"""Verified identity resolution and bounded per-process session caching."""

from __future__ import annotations

import hashlib
import math
import threading
import time
from collections import OrderedDict
from typing import Any, Callable

import httpx
import jwt
from supabase import AuthRetryableError, Client

from app.core.config import Settings
from app.core.exceptions import AuthError
from app.services.registration import activate, is_preview

User = dict[str, Any]


def cache_deadline(token: str, now: float) -> float:
    # Called only after the provider has verified the token. The metadata can
    # shorten the cache lifetime. It can never establish an identity.
    try:
        claims = jwt.decode(token, options={"verify_signature": False})
        expiry = float(claims["exp"])
    except (jwt.PyJWTError, KeyError, TypeError, ValueError, OverflowError):
        return now
    return min(now + 300, expiry) if math.isfinite(expiry) else now


class SessionCache:
    def __init__(self, clock: Callable[[], float] = time.time, capacity: int = 2000) -> None:
        self._clock = clock
        self._capacity = capacity
        self._lock = threading.Lock()
        self._entries: OrderedDict[bytes, tuple[User, float]] = OrderedDict()

    def lookup(self, token: str) -> User | None:
        key = hashlib.sha256(token.encode()).digest()
        with self._lock:
            entry = self._entries.get(key)
            if not entry:
                return None
            user, expiry = entry
            if expiry <= self._clock():
                del self._entries[key]
                return None
            self._entries.move_to_end(key)
            return user.copy()

    def remember(self, token: str, user: User) -> None:
        now = self._clock()
        expiry = cache_deadline(token, now)
        if expiry <= now:
            return
        key = hashlib.sha256(token.encode()).digest()
        with self._lock:
            self._entries[key] = (user.copy(), expiry)
            self._entries.move_to_end(key)
            while len(self._entries) > self._capacity:
                self._entries.popitem(last=False)

    def forget_token(self, token: str) -> None:
        with self._lock:
            self._entries.pop(hashlib.sha256(token.encode()).digest(), None)

    def forget_user(self, user_id: str) -> None:
        with self._lock:
            keys = [key for key, (user, _) in self._entries.items() if user["id"] == user_id]
            for key in keys:
                del self._entries[key]


def _offline_identity(token: str, settings: Settings) -> tuple[str, str]:
    if not settings.jwt_secret:
        raise AuthError("Authentication is temporarily unavailable.")
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=["HS256"],
            options={"verify_aud": False, "require": ["exp", "sub"]},
        )
    except jwt.PyJWTError as exc:
        raise AuthError("Invalid or expired token") from exc
    return str(payload["sub"]), str(payload.get("email") or "")


def resolve_user(db: Client, token: str, settings: Settings, cache: SessionCache) -> User:
    cached = cache.lookup(token)
    if cached is not None:
        return cached
    try:
        user = getattr(db.auth.get_user(token), "user", None)
        if not user or not user.id:
            raise AuthError("Invalid or expired token")
        user_id, email = str(user.id), str(user.email or "")
    except AuthError:
        raise
    except (httpx.TransportError, AuthRetryableError, TimeoutError, ConnectionError):
        user_id, email = _offline_identity(token, settings)
    except Exception as exc:
        # Authorization denials are definitive. Never re-interpret a rejected token.
        raise AuthError("Invalid or expired token") from exc
    if not user_id:
        raise AuthError("Invalid or expired token")
    preview = is_preview(email, settings)
    if not preview:
        # A valid auth-provider session alone does not prove invitation admission.
        activate(db, user_id)
    result = {
        "id": user_id,
        "email": email,
        "is_guest": preview,
    }
    cache.remember(token, result)
    return result
