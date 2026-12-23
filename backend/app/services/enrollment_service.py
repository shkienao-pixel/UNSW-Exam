"""Enrollment service — term-based course access.

Rules:
- Max 4 enrollments per user per term/year
- Cost: 100 credits per enrollment (configurable)
- Enrollment is unique per (user_id, course_id, term, year)
- Access expires when the term changes
"""

from __future__ import annotations

import logging
from typing import Any

from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.services import credit_service

logger = logging.getLogger(__name__)


def get_current_term() -> tuple[str, int]:
    cfg = get_settings()
    return cfg.current_term, cfg.current_year


def list_enrollments(supabase: Client, user_id: str, term: str, year: int) -> list[dict[str, Any]]:
    resp = (
        supabase.table("enrollments")
        .select("id, user_id, course_id, term, year, created_at")
        .eq("user_id", user_id)
        .eq("term", term)
        .eq("year", year)
        .order("created_at")
        .execute()
    )
    return resp.data or []


def is_enrolled(supabase: Client, user_id: str, course_id: str, term: str, year: int) -> bool:
    resp = (
        supabase.table("enrollments")
        .select("id")
        .eq("user_id", user_id)
        .eq("course_id", course_id)
        .eq("term", term)
        .eq("year", year)
        .limit(1)
        .execute()
    )
    return bool(resp.data)


def enroll(supabase: Client, user_id: str, course_id: str, term: str, year: int) -> dict[str, Any]:
    """Enroll user in a course for the given term/year. Deducts credits.

    Raises:
        AppError: already enrolled or over the 4-course limit
        InsufficientCreditsError: not enough credits
    """
    cfg = get_settings()

    result = credit_service.receipt(
        supabase,
        "enroll_with_credits",
        {
            "p_user_id": user_id,
            "p_course_id": course_id,
            "p_term": term,
            "p_year": year,
            "p_limit": cfg.enrollment_max_per_term,
            "p_cost": cfg.enrollment_cost,
        },
    )
    if result["ok"]:
        return result["enrollment"]
    if result.get("code") == "enrolled":
        raise AppError("已选此课程，无需重复选课")
    if result.get("code") == "full":
        raise AppError(f"每学期最多选 {cfg.enrollment_max_per_term} 门课，本学期已达上限")
    if result.get("code") == "missing":
        raise AppError("Course not found", 404)
    raise AppError("选课失败，请重试", 503)


def get_enrolled_course_ids(supabase: Client, user_id: str, term: str, year: int) -> set[str]:
    rows = list_enrollments(supabase, user_id, term, year)
    return {r["course_id"] for r in rows}
