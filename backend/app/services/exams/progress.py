"""Review progress and favorites, isolated by learner."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Optional

from supabase import Client

from app.core.exceptions import AppError

from .images import display_images

logger = logging.getLogger(__name__)


def list_favorites(
    supabase: Client,
    user_id: str,
    course_id: Optional[str] = None,
) -> list[dict]:
    """List favorited questions. course_id=None returns all courses."""
    q = (
        supabase.table("exam_question_favorites")
        .select("question_id, course_id, created_at, exam_questions(*)")
        .eq("user_id", user_id)
    )
    if course_id:
        q = q.eq("course_id", course_id)
    rows = q.order("created_at", desc=True).execute().data or []

    result: list[dict] = []
    for row in rows:
        q_data = row.get("exam_questions")
        if q_data:
            q_data["is_favorite"] = True
            q_data["favorited_at"] = row.get("created_at")
            result.append(q_data)
    return display_images(supabase, result, user_id)


def list_mistakes(
    supabase: Client,
    user_id: str,
    course_id: Optional[str] = None,
) -> list[dict]:
    """List user's mistakes (exam_attempts where mistake_status is not null), joined with question data."""
    q = (
        supabase.table("exam_attempts")
        .select(
            "question_id, course_id, user_answer, is_correct, feedback, "
            "mistake_status, mastered_at, created_at, "
            "exam_questions(id, question_text, question_type, options, correct_answer, explanation, source_type, page_image_url, has_visual)"
        )
        .eq("user_id", user_id)
        .not_.is_("mistake_status", "null")
    )
    if course_id:
        q = q.eq("course_id", course_id)
    rows = q.order("created_at", desc=True).execute().data or []

    result: list[dict] = []
    for row in rows:
        q_data = row.get("exam_questions")
        if not q_data:
            continue
        item = {
            "question_id": row["question_id"],
            "course_id": row["course_id"],
            "user_answer": row.get("user_answer"),
            "is_correct": row.get("is_correct"),
            "feedback": row.get("feedback"),
            "mistake_status": row.get("mistake_status"),
            "mastered_at": row.get("mastered_at"),
            "created_at": row.get("created_at"),
            "question_text": q_data.get("question_text"),
            "question_type": q_data.get("question_type"),
            "options": q_data.get("options"),
            "correct_answer": q_data.get("correct_answer"),
            "explanation": q_data.get("explanation"),
            "source_type": q_data.get("source_type"),
            "page_image_url": q_data.get("page_image_url"),
            "has_visual": bool(q_data.get("has_visual", False)),
        }
        result.append(item)
    return display_images(supabase, result, user_id)


def set_mistake_status(
    supabase: Client,
    user_id: str,
    question_id: int,
    status: Optional[str],
) -> bool:
    """Update mistake_status for a specific attempt. status=None removes from mistake list."""
    update_data: dict = {"mistake_status": status}
    if status == "mastered":
        update_data["mastered_at"] = datetime.now(timezone.utc).isoformat()
    if status is None:
        update_data["mastered_at"] = None
    rows = (
        supabase.table("exam_attempts")
        .update(update_data)
        .eq("user_id", user_id)
        .eq("question_id", question_id)
        .execute()
        .data
    )
    if not rows:
        raise AppError("未找到该错题。", 404)
    return True


def toggle_favorite(supabase: Client, user_id: str, question_id: int, course_id: str) -> bool:
    response = (
        supabase.rpc(
            "toggle_exam_favorite",
            {"p_user_id": user_id, "p_course_id": course_id, "p_question_id": question_id},
        )
        .execute()
        .data
    )
    if not response or not response.get("ok"):
        raise AppError("请先解锁试卷或检查题目所属课程。", 403)
    return response["is_favorite"]
