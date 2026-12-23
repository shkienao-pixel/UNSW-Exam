"""Persistent queue operations. Only the current claim can publish results (041)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import UUID

from supabase import Client

from app.services import credit_service

# Explicit projection keeps internal ownership tokens off the public API.
_JOB_FIELDS = (
    "id,user_id,course_id,job_type,status,output_id,error_msg,created_at,updated_at,request_payload"
)


class LostClaim(Exception):
    """Another worker has taken ownership, or this job has already finished."""


def _first(data: list[dict] | dict | None) -> dict | None:
    if isinstance(data, list):
        return data[0] if data else None
    return data


def get_job(
    db: Client,
    job_id: str,
    user_id: str,
    *,
    course_id: str | None = None,
    job_type: str | None = None,
) -> dict | None:
    try:
        job_id = str(UUID(job_id))
    except ValueError:
        return None
    query = db.table("generation_jobs").select(_JOB_FIELDS).eq("id", job_id).eq("user_id", user_id)
    if course_id is not None:
        query = query.eq("course_id", course_id)
    if job_type is not None:
        query = query.eq("job_type", job_type)
    return _first(query.limit(1).execute().data)


def reclaim_stale_processing_jobs(db: Client, timeout_seconds: int) -> int:
    now = datetime.now(timezone.utc)
    result = (
        db.table("generation_jobs")
        .update({"status": "pending", "claim_id": None, "updated_at": now.isoformat()})
        .eq("status", "processing")
        .lt("updated_at", (now - timedelta(seconds=timeout_seconds)).isoformat())
        .execute()
    )
    return len(result.data or [])


def claim_next_pending_job(db: Client) -> dict | None:
    return _first(db.rpc("claim_next_generation_job", {}).execute().data)


def set_progress(db: Client, job: dict, progress: int) -> None:
    payload = {**job["request_payload"], "progress": progress}
    updated = (
        db.table("generation_jobs")
        .update({"request_payload": payload, "updated_at": datetime.now(timezone.utc).isoformat()})
        .eq("id", job["id"])
        .eq("status", "processing")
        .eq("claim_id", job["claim_id"])
        .execute()
        .data
    )
    if not updated:
        raise LostClaim


def complete_job(
    db: Client, job_id: str, claim_id: str, user_id: str, job_type: str, payload: dict
) -> dict:
    result = credit_service.receipt(
        db,
        "complete_generation",
        {
            "p_job_id": job_id,
            "p_user_id": user_id,
            "p_claim_id": claim_id,
            "p_price": credit_service.COSTS[f"gen_{job_type}"],
            "p_result": payload,
        },
    )
    if not result["ok"]:
        raise LostClaim
    return result


def fail_job(db: Client, job: dict, error_msg: str) -> bool:
    result = credit_service.receipt(
        db,
        "fail_generation",
        {
            "p_job_id": job["id"],
            "p_claim_id": job["claim_id"],
            "p_message": error_msg[:500],
        },
    )
    return result["ok"]
