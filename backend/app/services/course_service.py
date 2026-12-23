"""Shared course catalog, managed by administrators."""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from typing import Any

from supabase import Client

from app.core.exceptions import AppError, NotFoundError

logger = logging.getLogger(__name__)

_COURSE_CODE_RE = re.compile(r"[^A-Z0-9]")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _normalize_course_code(code: str) -> str:
    return _COURSE_CODE_RE.sub("", code.upper().strip())


# ── Courses ──────────────────────────────────────────────────────────────────


def list_courses(supabase: Client) -> list[dict[str, Any]]:
    """List all courses — courses are shared/admin-managed, visible to all users."""
    resp = (
        supabase.table("courses")
        .select("id, code, name, exam_date, created_at, updated_at")
        .order("code")
        .execute()
    )
    return resp.data or []


def get_course(supabase: Client, course_id: str, user_id: str | None = None) -> dict[str, Any]:
    """Get a course by ID. user_id is accepted but not used for filtering (courses are shared)."""
    resp = (
        supabase.table("courses")
        .select("id, code, name, exam_date, created_at, updated_at")
        .eq("id", course_id)
        .limit(1)
        .execute()
    )
    if not resp.data:
        raise NotFoundError("Course")
    return resp.data[0]


def create_course(
    supabase: Client,
    code: str,
    name: str,
    created_by: str | None = None,
    exam_date: datetime | None = None,
) -> dict[str, Any]:
    """Admin only: create a shared course."""
    normalized = _normalize_course_code(code)
    if not normalized:
        raise AppError("Course code must contain at least one alphanumeric character")

    now = _now_iso()
    payload: dict[str, Any] = {
        "code": normalized,
        "name": name.strip(),
        "created_at": now,
        "updated_at": now,
    }
    if exam_date is not None:
        payload["exam_date"] = exam_date.isoformat()
    if created_by:
        payload["created_by"] = created_by

    resp = supabase.table("courses").insert(payload).execute()
    if not resp.data:
        raise AppError("Failed to create course")
    return resp.data[0]


def delete_course(supabase: Client, course_id: str) -> None:
    """Admin only: delete a course."""
    supabase.table("courses").delete().eq("id", course_id).execute()


def set_exam_date(supabase: Client, course_id: str, exam_date: "datetime | None") -> dict[str, Any]:
    """Admin only: set or clear the exam date for a course."""
    value = exam_date.isoformat() if exam_date is not None else None
    # supabase-py update().eq() returns SyncFilterRequestBuilder in some versions,
    # which does not support chaining .select() afterwards.
    (
        supabase.table("courses")
        .update({"exam_date": value, "updated_at": _now_iso()})
        .eq("id", course_id)
        .execute()
    )
    fetch = (
        supabase.table("courses")
        .select("id, code, name, exam_date, created_at, updated_at")
        .eq("id", course_id)
        .execute()
    )
    if not fetch.data:
        raise NotFoundError("Course")
    return fetch.data[0]
