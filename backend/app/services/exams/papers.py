"""Past paper access, mock history and the last attempt for each question."""

from __future__ import annotations

import logging

from supabase import Client

from app.core.exceptions import AppError

from .images import display_images
from .questions import _normalize_past_exam_question

logger = logging.getLogger(__name__)


def get_past_exam_list(supabase: Client, course_id: str, user_id: str | None = None) -> list[dict]:
    """List past exam artifacts that have extracted questions, with question counts and unlock status."""
    rows = (
        supabase.table("exam_questions")
        .select("artifact_id")
        .eq("course_id", course_id)
        .eq("source_type", "past_exam")
        .execute()
        .data
    ) or []

    counts: dict[int, int] = {}
    for row in rows:
        aid = row.get("artifact_id")
        if aid:
            counts[aid] = counts.get(aid, 0) + 1

    if not counts:
        return []

    arts = (
        supabase.table("artifacts")
        .select("id, file_name, created_at")
        .eq("course_id", course_id)
        .eq("status", "approved")
        .in_("id", list(counts.keys()))
        .execute()
        .data
    ) or []

    # Fetch which artifacts this user has already unlocked
    unlocked_ids: set[int] = set()
    if user_id:
        unlock_rows = (
            supabase.table("exam_unlocks")
            .select("artifact_id")
            .eq("user_id", user_id)
            .in_("artifact_id", list(counts.keys()))
            .execute()
            .data
        ) or []
        unlocked_ids = {r["artifact_id"] for r in unlock_rows}

    return [
        {
            "artifact_id": a["id"],
            "file_name": a["file_name"],
            "question_count": counts.get(a["id"], 0),
            "created_at": a["created_at"],
            "is_unlocked": a["id"] in unlocked_ids,
        }
        for a in arts
    ]


def unlock_past_exam(supabase: Client, user_id: str, course_id: str, artifact_id: int) -> bool:
    """Return True when this request granted access to the paper."""
    from app.services import credit_service, purchases

    result = purchases.unlock_content(
        supabase,
        user_id,
        course_id,
        "past_exam",
        credit_service.COSTS["exam_past_unlock"],
        artifact_id,
    )
    return not result["already_unlocked"]


def get_mock_sessions(supabase: Client, course_id: str) -> list[dict]:
    """List mock question sessions for this course."""
    rows = (
        supabase.table("exam_questions")
        .select("mock_session_id, created_at")
        .eq("course_id", course_id)
        .eq("source_type", "mock")
        .not_.is_("mock_session_id", "null")
        .execute()
        .data
    ) or []

    sessions: dict[str, dict] = {}
    for row in rows:
        sid = row.get("mock_session_id")
        if not sid:
            continue
        if sid not in sessions:
            sessions[sid] = {
                "session_id": sid,
                "question_count": 0,
                "created_at": row["created_at"],
            }
        sessions[sid]["question_count"] += 1

    return sorted(sessions.values(), key=lambda x: x["created_at"], reverse=True)


def questions_with_progress(
    supabase: Client,
    user_id: str,
    course_id: str,
    artifact_id: int | None,
    mock_session_id: str | None,
) -> list[dict]:
    if (artifact_id is None) == (mock_session_id is None):
        raise AppError(status_code=422, detail="Provide artifact_id or mock_session_id")

    if artifact_id is not None:
        # Verify the user has unlocked this past exam
        unlock_row = (
            supabase.table("exam_unlocks")
            .select("artifact_id")
            .eq("user_id", user_id)
            .eq("artifact_id", artifact_id)
            .limit(1)
            .execute()
            .data
        )
        if not unlock_row:
            raise AppError(status_code=403, detail="请先解锁该试卷（150积分）")

    q = supabase.table("exam_questions").select("*").eq("course_id", course_id)
    if artifact_id is not None:
        q = q.eq("artifact_id", artifact_id).eq("source_type", "past_exam")
    else:
        q = q.eq("mock_session_id", mock_session_id).eq("source_type", "mock")

    rows = q.order("question_index").execute().data or []
    rows = [_normalize_past_exam_question(row) for row in rows]

    if rows:
        q_ids = [r["id"] for r in rows]
        uid = user_id

        fav_rows = (
            supabase.table("exam_question_favorites")
            .select("question_id")
            .eq("user_id", uid)
            .eq("course_id", course_id)
            .in_("question_id", q_ids)
            .execute()
            .data
        ) or []
        fav_ids = {r["question_id"] for r in fav_rows}

        attempt_rows = (
            supabase.table("exam_attempts")
            .select("question_id, user_answer, is_correct, feedback")
            .eq("user_id", uid)
            .eq("course_id", course_id)
            .in_("question_id", q_ids)
            .execute()
            .data
        ) or []
        attempt_map = {r["question_id"]: r for r in attempt_rows}

        for row in rows:
            row["is_favorite"] = row["id"] in fav_ids
            attempt = attempt_map.get(row["id"])
            row["prev_answer"] = attempt["user_answer"] if attempt else None
            row["prev_correct"] = attempt["is_correct"] if attempt else None
            row["prev_feedback"] = attempt["feedback"] if attempt else None

    return display_images(supabase, rows, user_id)
