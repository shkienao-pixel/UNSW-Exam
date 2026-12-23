"""Student practice generation, Q&A, translation and job status."""

from __future__ import annotations

import logging
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Path
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from supabase import Client

from app.core.dependencies import get_current_user, get_db, require_member
from app.core.exceptions import AppError
from app.harness.factory import make_generation_harness
from app.harness.streaming import stream_answer
from app.harness.types import GenerationRequest
from app.routers.translations import TranslateRequest, translations
from app.services import generation_queue, job_service
from app.services.course_service import get_course

router = APIRouter()
logger = logging.getLogger(__name__)


class GenerateRequest(BaseModel):
    scope_set_id: int | None = None
    artifact_ids: list[int] | None = None
    num_questions: int = 10
    exclude_topics: list[str] = []


class HistoryMessage(BaseModel):
    role: str  # "user" | "assistant"
    content: str


class AskRequest(BaseModel):
    question: str
    scope_set_id: int | None = None
    context_mode: str = "all"
    require_context: bool = False
    history: list[HistoryMessage] = []
    course_name: str = ""


def _ask_request(
    user_id: str, course_id: str, body: AskRequest, *, artifact_id: int | None = None
) -> GenerationRequest:
    if not body.question.strip():
        raise AppError("请输入问题。")
    return GenerationRequest(
        user_id=user_id,
        course_id=course_id,
        job_type="ask",
        scope_set_id=body.scope_set_id,
        question=body.question.strip(),
        artifact_ids=[artifact_id] if artifact_id is not None else None,
        context_mode="materials" if artifact_id is not None else body.context_mode,
        require_context=artifact_id is not None or body.require_context,
        course_name=body.course_name,
        history=[m.model_dump() for m in body.history if m.role in {"user", "assistant"}],
    )


@router.get("/{course_id}/job-requests/{request_id}")
def get_submission(
    course_id: str,
    request_id: UUID,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, str]:
    """Recover a missing receipt. This never starts or charges for a job."""
    return generation_queue.find_request(supabase, current_user["id"], course_id, request_id)


@router.get("/{course_id}/jobs/{job_id}")
def get_job_status(
    course_id: str,
    job_id: str,
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Poll async generation job status."""
    job = job_service.get_job(supabase, job_id, current_user["id"], course_id=course_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@router.post("/{course_id}/generate/quiz")
def gen_quiz(
    course_id: str,
    body: GenerateRequest,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
    request_id: UUID | None = Header(default=None, alias="Idempotency-Key"),
) -> dict[str, Any]:
    """Kick off async quiz generation. Returns {job_id} immediately."""
    get_course(supabase, course_id)
    return generation_queue.submit(
        supabase, current_user["id"], course_id, "quiz", body.model_dump(), request_id
    )


@router.post("/{course_id}/generate/flashcards")
def gen_flashcards(
    course_id: str,
    body: GenerateRequest,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
    request_id: UUID | None = Header(default=None, alias="Idempotency-Key"),
) -> dict[str, Any]:
    """Kick off async flashcards generation. Returns {job_id} immediately."""
    get_course(supabase, course_id)
    return generation_queue.submit(
        supabase, current_user["id"], course_id, "flashcards", body.model_dump(), request_id
    )


@router.post("/{course_id}/generate/ask")
def ask_question(
    course_id: str,
    body: AskRequest,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Answer directly or from the requested sources, with an optional illustration."""
    get_course(supabase, course_id)
    request = _ask_request(current_user["id"], course_id, body)
    harness = make_generation_harness("ask", mode="sync")
    try:
        result = harness.run_sync(supabase, request)
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Tutor failed (%s)", type(exc).__name__)
        raise AppError("未能完成回答，请稍后再试。", 503) from exc

    return {
        "question": body.question,
        "answer": result.content,
        "sources": result.sources,
        "image_url": result.extra.get("image_url"),
        "model_used": result.model_used,
    }


@router.post("/{course_id}/generate/ask/stream")
def ask_question_stream(
    course_id: str,
    body: AskRequest,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> StreamingResponse:
    """流式 SSE 版 /ask：tokens 实时推送给前端，降低用户等待焦虑。

    SSE 事件格式（data: JSON）：
      {"type": "status",  "phase": "filtering"|"generating"}
      {"type": "token",   "text": "..."}
      {"type": "done",    "answer": "...", "sources": [...], "image_url": null, "model_used": "..."}
      {"type": "error",   "message": "...", "code": "INSUFFICIENT_CREDITS"|null}
    """
    get_course(supabase, course_id)
    return _stream(supabase, _ask_request(current_user["id"], course_id, body))


@router.post("/{course_id}/generate/ask/file/{artifact_id}/stream")
def ask_about_file(
    course_id: str,
    artifact_id: Annotated[int, Path(gt=0)],
    body: AskRequest,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> StreamingResponse:
    """Stream an answer grounded in a single accessible file. No fallback to other sources."""
    if body.scope_set_id is not None:
        raise AppError("一次只能选择一份资料或一个分组。", 422)
    get_course(supabase, course_id)
    request = _ask_request(current_user["id"], course_id, body, artifact_id=artifact_id)
    return _stream(supabase, request)


def _stream(supabase: Client, request: GenerationRequest) -> StreamingResponse:
    return StreamingResponse(
        stream_answer(supabase, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/{course_id}/generate/translate")
def translate_texts(
    course_id: str,
    body: TranslateRequest,
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Translate an ordered batch. A partial result is a retryable failure."""
    get_course(supabase, course_id)
    return translations(supabase, body)
