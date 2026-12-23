"""Shared admin credential verification and in-process throttling."""

from __future__ import annotations

import hmac
import logging
import threading
import time
from collections import OrderedDict, deque
from dataclasses import dataclass, field
from typing import Callable

from fastapi import Header, HTTPException, Request

logger = logging.getLogger(__name__)


@dataclass
class Attempts:
    times: deque[float] = field(default_factory=deque)
    locked_until: float = 0.0


class AdminAccess:
    """One failure window per peer across every administrative route in this app."""

    def __init__(self, secrets: set[str], clock: Callable[[], float] = time.monotonic) -> None:
        self._secrets = tuple(s.encode() for s in secrets if s)
        self._clock = clock
        self._peers: OrderedDict[str, Attempts] = OrderedDict()
        self._lock = threading.Lock()

    def verify(self, ip: str, secret: str | None, detail: str = "Admin access required") -> None:
        value = (secret or "").encode()
        with self._lock:
            now = self._clock()
            history = self._peers.get(ip)
            if history and history.locked_until > now:
                remaining = max(1, int(history.locked_until - now))
                raise HTTPException(
                    status_code=429,
                    detail=f"Too many failed admin attempts. Try again in {remaining}s.",
                    headers={"Retry-After": str(remaining)},
                )
            if value and any(hmac.compare_digest(value, expected) for expected in self._secrets):
                return
            if not history:
                if len(self._peers) >= 8192:
                    self._peers.popitem(last=False)
                history = self._peers[ip] = Attempts()
            self._peers.move_to_end(ip)
            while history.times and history.times[0] < now - 60:
                history.times.popleft()
            history.times.append(now)
            if len(history.times) >= 10:
                history.locked_until = now + 300
                history.times.clear()
                logger.warning("Admin authentication locked out for peer %s", ip)
        raise HTTPException(status_code=403, detail=detail)


def _verify(request: Request, secret: str | None, detail: str) -> None:
    ip = request.client.host if request.client else "unknown"
    access: AdminAccess = request.app.state.admin_access
    access.verify(ip, secret, detail)


def require_admin(request: Request, x_admin_secret: str = Header(default="")) -> None:
    _verify(request, x_admin_secret, "Admin access required")


def require_manager(request: Request, x_admin_secret: str = Header(default="")) -> None:
    _verify(request, x_admin_secret, "Forbidden")


def require_feedback_admin(
    request: Request, x_admin_secret: str | None = Header(default=None)
) -> None:
    # The legacy feedback API declares a nullable header. Its authorization is identical.
    _verify(request, x_admin_secret, "Forbidden")
