"""Commit a moderation decision with its original one-credit reward (048)."""

from __future__ import annotations

from typing import Any

from supabase import Client

from app.core.exceptions import AppError, NotFoundError
from app.services import credit_service


def _decide(db: Client, resource: str, params: dict[str, Any]) -> tuple[dict, bool]:
    result = credit_service.receipt(db, "moderate_" + resource, params)
    if result.get("code") == "missing":
        raise NotFoundError(resource.capitalize())
    if not result["ok"] or not isinstance(result.get("item"), dict):
        raise AppError("未能确认审核状态，请刷新后重试。", 503)
    return result["item"], result.get("changed") is True


def feedback(db: Client, feedback_id: str, status: str) -> dict:
    row, _ = _decide(db, "feedback", {"p_id": feedback_id, "p_status": status})
    return row


def material(
    db: Client, artifact_id: int, status: str, reason: str | None = None
) -> tuple[dict, bool]:
    return _decide(db, "artifact", {"p_id": artifact_id, "p_status": status, "p_reason": reason})
