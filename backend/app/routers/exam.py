"""Exam routes: real past-exam questions + mock generation + grading + favorites.

Mounted at two prefixes in main.py:
  /courses/{course_id}  → router      (course-scoped routes)
  (root)                → global_router (GET /exam/favorites — all courses)
"""

from __future__ import annotations

import logging
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel
from supabase import Client

from app.core.dependencies import get_current_user, get_db, require_member
from app.services import generation_queue
from app.services.course_service import get_course
from app.services.exams import grading, images, papers, progress, receipts

router = APIRouter()
global_router = APIRouter()
logger = logging.getLogger(__name__)


# ── Request schemas ───────────────────────────────────────────────────────────


class SubmitAnswerItem(BaseModel):
    question_id: int
    user_answer: str


class SubmitRequest(BaseModel):
    answers: list[SubmitAnswerItem]


class MockGenerateRequest(BaseModel):
    num_mcq: int = 10
    num_short: int = 5


class AnswerImageRequest(BaseModel):
    data: str  # base64-encoded image bytes
    mime_type: str  # e.g. "image/png" or "image/jpeg"


# ── Answer image upload ────────────────────────────────────────────────────────


@router.post("/exam/answer-image")
def upload_answer_image(
    course_id: str,
    body: AnswerImageRequest,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, str]:
    """Upload a base64-encoded answer image, return a temporary URL."""
    get_course(supabase, course_id)
    url = images.upload_answer(supabase, current_user["id"], body.data, body.mime_type)
    return {"url": url}


@router.get("/exam/past-exams")
def list_past_exams(
    course_id: str,
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List past exam files with unlock status for the current user."""
    return papers.get_past_exam_list(supabase, course_id, user_id=current_user["id"])


@router.post("/exam/past/{artifact_id}/unlock")
def unlock_past_exam(
    course_id: str,
    artifact_id: int,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Unlock a past exam paper for the current user (costs 150 credits, one-time)."""
    fresh = papers.unlock_past_exam(supabase, current_user["id"], course_id, artifact_id)
    return {"ok": True, "newly_unlocked": fresh}


# ── Questions ─────────────────────────────────────────────────────────────────


@router.get("/exam/questions")
def get_questions(
    course_id: str,
    artifact_id: Optional[int] = None,
    mock_session_id: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Get all questions for a past exam artifact or mock session.

    Also returns per-question is_favorite and prev_answer (last attempt) for the user.
    """
    rows = papers.questions_with_progress(
        supabase, current_user["id"], course_id, artifact_id, mock_session_id
    )
    return {"questions": rows, "total": len(rows)}


# ── Mock generation (async job) ───────────────────────────────────────────────


@router.post("/exam/mock/generate")
def generate_mock(
    course_id: str,
    body: MockGenerateRequest,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
    request_id: UUID | None = Header(default=None, alias="Idempotency-Key"),
) -> dict[str, Any]:
    """Trigger async mock question generation. Returns {job_id, session_id}.

    The separate session_id is used as mock_session_id to fetch questions.
    """
    if body.num_mcq < 0 or body.num_short < 0 or body.num_mcq + body.num_short < 1:
        raise HTTPException(status_code=422, detail="请至少生成一道题。")

    return generation_queue.submit(
        supabase, current_user["id"], course_id, "exam_mock", body.model_dump(), request_id
    )


@router.get("/exam/mock/sessions")
def list_mock_sessions(
    course_id: str,
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List historical mock question sessions for this course."""
    return papers.get_mock_sessions(supabase, course_id)


# ── Submit & grade ─────────────────────────────────────────────────────────────


@router.post("/exam/submit")
def submit_answers(
    course_id: str,
    body: SubmitRequest,
    request_id: UUID | None = Header(default=None, alias="Idempotency-Key"),
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Submit answers for AI grading. MCQ graded locally; short answers via GPT. Costs 50 credits."""
    answers = [item.model_dump() for item in body.answers]
    return {
        "results": grading.grade_answers(
            supabase, current_user["id"], course_id, answers, request_id
        )
    }


@router.get("/exam/submissions/{request_id}")
def get_submission(
    course_id: str,
    request_id: UUID,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Recover a response scoped to this member and course, without resubmitting the paper."""
    return receipts.lookup(supabase, current_user["id"], course_id, request_id)


@router.post("/exam/favorites/{question_id}")
def toggle_favorite(
    course_id: str,
    question_id: int,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Toggle favorite status for a question. Returns current state."""
    is_fav = progress.toggle_favorite(supabase, current_user["id"], question_id, course_id)
    return {"is_favorite": is_fav}


@router.get("/exam/favorites")
def list_course_favorites(
    course_id: str,
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List user's favorited questions in this course."""
    return progress.list_favorites(supabase, current_user["id"], course_id)


# ── Global favorites (all courses, for mistakes/favorites page) ────────────────


@global_router.get("/exam/favorites")
def list_all_favorites(
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List all favorited questions across all courses (for the Mistakes page)."""
    return progress.list_favorites(supabase, current_user["id"])


# ── Mistakes (per course) ──────────────────────────────────────────────────────


@router.get("/exam/mistakes")
def list_course_mistakes(
    course_id: str,
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List user's mistakes for this course."""
    return progress.list_mistakes(supabase, current_user["id"], course_id)


# ── Global mistakes (all courses) ─────────────────────────────────────────────


@global_router.get("/exam/mistakes")
def list_all_mistakes(
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List all mistakes across all courses."""
    return progress.list_mistakes(supabase, current_user["id"])


@global_router.patch("/exam/mistakes/{question_id}/master")
def master_mistake(
    question_id: int,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Mark a mistake as mastered."""
    progress.set_mistake_status(supabase, current_user["id"], question_id, "mastered")
    return {"ok": True}


@global_router.delete("/exam/mistakes/{question_id}")
def delete_mistake(
    question_id: int,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Remove a question from the mistakes list."""
    progress.set_mistake_status(supabase, current_user["id"], question_id, None)
    return {"ok": True}
