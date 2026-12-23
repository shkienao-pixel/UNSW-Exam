"""Claim or recover a paid submission without storing a second copy of answers."""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import datetime, timezone
from uuid import UUID

from supabase import Client

from app.core.exceptions import AppError, NotFoundError
from app.services import credit_service

logger = logging.getLogger(__name__)
TABLE = "exam_submission_receipts"


def claim(
    db: Client, user_id: str, course_id: str, request_id: UUID, answers: list[dict], cost: int
) -> dict:
    payload = json.dumps(
        sorted(answers, key=lambda a: a["question_id"]), sort_keys=True, separators=(",", ":")
    )
    result = credit_service.receipt(
        db,
        "claim_exam_submission",
        {
            "p_user_id": user_id,
            "p_course_id": course_id,
            "p_request_id": str(request_id),
            "p_cost": cost,
            "p_fingerprint": hashlib.sha256(payload.encode()).hexdigest(),
        },
    )
    if result.get("code") == "conflict":
        raise AppError("SUBMISSION_MISMATCH", 409)
    if result.get("code") == "pending":
        raise AppError("SUBMISSION_IN_PROGRESS", 409)
    if not result["ok"] or (not result.get("claim_id") and not result.get("results")):
        raise AppError("SUBMISSION_UNCONFIRMED", 503)
    return result


def release(db: Client, user_id: str, request_id: UUID, claim_id: str) -> None:
    # If the write committed but the HTTP response was lost, retain the receipt.
    try:
        (
            db.table(TABLE)
            .delete()
            .eq("user_id", user_id)
            .eq("request_id", str(request_id))
            .eq("claim_id", claim_id)
            .is_("results", "null")
            .execute()
        )
    except Exception:
        logger.warning("Could not release a grading claim; the lease will expire")


def lookup(db: Client, user_id: str, course_id: str, request_id: UUID) -> dict:
    try:
        rows = (
            db.table(TABLE)
            .select("lease_until,results")
            .eq("user_id", user_id)
            .eq("course_id", course_id)
            .eq("request_id", str(request_id))
            .limit(1)
            .execute()
            .data
        )
    except Exception as exc:
        raise AppError("SUBMISSION_UNCONFIRMED", 503) from exc
    if not rows:
        raise NotFoundError("Submission")
    row = rows[0]
    if row.get("results"):
        return {"status": "done", "results": row["results"]}
    deadline = datetime.fromisoformat(row["lease_until"].replace("Z", "+00:00"))
    return {"status": "pending" if deadline > datetime.now(timezone.utc) else "expired"}
