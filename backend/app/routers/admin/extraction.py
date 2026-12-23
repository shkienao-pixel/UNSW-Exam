"""Administration for extraction."""

from __future__ import annotations

from typing import Any

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
)
from supabase import Client

from app.core.admin_access import require_admin
from app.core.dependencies import get_db
from app.routers.translations import TranslateRequest, translations
from app.services.exams.images import display_images
from app.services.material_tasks import extract_paper

router = APIRouter()


@router.post("/artifacts/{artifact_id}/extract-questions")
def extract_questions_for_artifact(
    artifact_id: int,
    background_tasks: BackgroundTasks,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Manually trigger (re-)extraction of questions from a past_exam artifact.

    Deletes any existing questions for this artifact first so it re-runs cleanly.
    """
    art_rows = supabase.table("artifacts").select("*").eq("id", artifact_id).execute().data or []
    if not art_rows:
        raise HTTPException(status_code=404, detail="Artifact not found")
    art = art_rows[0]
    if art.get("doc_type") != "past_exam":
        raise HTTPException(
            status_code=400, detail="Only past_exam artifacts support question extraction"
        )
    if art.get("extraction_status") == "extracting":
        raise HTTPException(
            status_code=409, detail="Extraction already in progress for this artifact"
        )

    # Delete existing questions and stale crop images before re-extraction
    supabase.table("exam_questions").delete().eq("artifact_id", artifact_id).execute()
    from app.services.exams.pages import purge_artifact_page_images

    purge_artifact_page_images(supabase, artifact_id)

    background_tasks.add_task(extract_paper, supabase, art)
    return {
        "ok": True,
        "artifact_id": artifact_id,
        "message": "Question extraction started in background",
    }


@router.get("/artifacts/{artifact_id}/questions")
def list_artifact_questions(
    artifact_id: int,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List extracted questions for a past_exam artifact (admin preview)."""
    rows = (
        supabase.table("exam_questions")
        .select(
            "id, question_index, question_type, question_text, options, correct_answer, has_visual, page_image_url"
        )
        .eq("artifact_id", artifact_id)
        .eq("source_type", "past_exam")
        .order("question_index")
        .execute()
        .data
        or []
    )
    return display_images(supabase, rows)


@router.delete("/questions/{question_id}")
def delete_question(
    question_id: int,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Delete a single extracted question (admin correction)."""
    supabase.table("exam_questions").delete().eq("id", question_id).execute()
    return {"ok": True, "deleted_id": question_id}


@router.post("/courses/{course_id}/extract-all-questions")
def extract_all_questions_for_course(
    course_id: str,
    background_tasks: BackgroundTasks,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Re-extract questions from ALL approved past_exam artifacts in a course."""
    arts = (
        supabase.table("artifacts")
        .select("*")
        .eq("course_id", course_id)
        .eq("doc_type", "past_exam")
        .eq("status", "approved")
        .execute()
        .data
        or []
    )
    if not arts:
        raise HTTPException(
            status_code=404, detail="No approved past_exam artifacts found in this course"
        )

    # Clear all existing questions and stale crop images
    artifact_ids = [a["id"] for a in arts]
    supabase.table("exam_questions").delete().in_("artifact_id", artifact_ids).execute()
    from app.services.exams.pages import purge_artifact_page_images

    for aid in artifact_ids:
        purge_artifact_page_images(supabase, aid)

    for art in arts:
        background_tasks.add_task(extract_paper, supabase, art)

    return {
        "ok": True,
        "count": len(arts),
        "message": f"Started extraction for {len(arts)} artifacts",
    }


@router.get("/courses/{course_id}/extraction-status")
def get_extraction_status(
    course_id: str,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Return extraction progress: how many past_exam artifacts have questions extracted."""
    arts = (
        supabase.table("artifacts")
        .select("id, extraction_status")
        .eq("course_id", course_id)
        .eq("doc_type", "past_exam")
        .eq("status", "approved")
        .execute()
        .data
        or []
    )
    total = len(arts)
    if total == 0:
        return {"total": 0, "done": 0, "failed": 0, "extracting": 0}

    done = sum(1 for a in arts if a.get("extraction_status") == "done")
    failed = sum(1 for a in arts if a.get("extraction_status") == "failed")
    extracting = sum(1 for a in arts if a.get("extraction_status") == "extracting")
    return {"total": total, "done": done, "failed": failed, "extracting": extracting}


@router.post("/questions/translate")
def translate_extracted_solution(
    body: TranslateRequest, _: None = Depends(require_admin), db: Client = Depends(get_db)
) -> dict[str, list[str]]:
    return translations(db, body)
