"""Purchase access with PostgreSQL transactions. See migration 039."""

from __future__ import annotations

from typing import Any

from supabase import Client

from app.core.exceptions import AppError, NotFoundError
from app.services import credit_service, file_links


def unlock_files(
    db: Client, user_id: str, course_id: str, artifact_id: int | None = None
) -> dict[str, Any]:
    result = credit_service.receipt(
        db,
        "unlock_study_files",
        {
            "p_user_id": user_id,
            "p_course_id": course_id,
            "p_artifact_id": artifact_id,
            "p_cost": credit_service.COSTS["unlock_upload"],
        },
    )
    if result["ok"]:
        if artifact_id is not None:
            # The purchase has already committed. A failed link lookup is recoverable
            # from the library and must never surface as a failed payment.
            try:
                url = file_links.approved_links(db, course_id, [artifact_id]).get(artifact_id)
            except Exception:
                url = None
            return {**result, "storage_url": url or None}
        return result
    if result.get("code") == "missing":
        raise NotFoundError("Artifact")
    if result.get("code") == "unapproved":
        raise AppError("Only approved files can be unlocked")
    raise AppError("Could not confirm file access", 503)


def unlock_content(
    db: Client, user_id: str, course_id: str, kind: str, cost: int, artifact_id: int | None = None
) -> dict[str, Any]:
    result = credit_service.receipt(
        db,
        "unlock_study_content",
        {
            "p_user_id": user_id,
            "p_course_id": course_id,
            "p_kind": kind,
            "p_cost": cost,
            "p_artifact_id": artifact_id,
        },
    )
    if result["ok"]:
        return result
    if result.get("code") == "missing":
        raise AppError("Content not available yet", 404)
    raise AppError("Could not confirm access", 503)
