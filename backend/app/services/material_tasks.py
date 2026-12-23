"""Background processing for approved course materials."""

from __future__ import annotations

import logging

from supabase import Client

logger = logging.getLogger(__name__)


def extract_paper(supabase: Client, artifact: dict) -> None:
    """Background task: extract exam questions from past_exam type artifacts.

    Sets extraction_status = 'extracting' at start, 'done' or 'failed' at end.
    Must be a sync function (not async) so FastAPI runs it in a thread pool.
    """
    if artifact.get("doc_type") != "past_exam":
        return
    sp = artifact.get("storage_path")
    ft = artifact.get("file_type", "pdf")
    if not sp or ft not in ("pdf", "word", "text"):
        return

    artifact_id = artifact["id"]

    try:
        supabase.table("artifacts").update({"extraction_status": "extracting"}).eq(
            "id", artifact_id
        ).execute()
    except Exception:
        pass  # status tracking is best-effort

    try:
        from app.core.config import get_settings
        from app.services.exams.extraction import extract_questions_from_artifact
        from app.services.llm_key_service import get_api_key

        openai_key = get_api_key("openai", supabase) or get_settings().openai_api_key
        questions = extract_questions_from_artifact(
            supabase,
            artifact_id,
            artifact["course_id"],
            openai_key,
        )
        final_status = "done" if questions else "failed"
        logger.info(
            "extract_paper: extracted %d questions for artifact %s → %s",
            len(questions),
            artifact_id,
            final_status,
        )
        supabase.table("artifacts").update({"extraction_status": final_status}).eq(
            "id", artifact_id
        ).execute()
    except Exception as exc:
        logger.warning("extract_paper failed for artifact %s: %s", artifact_id, exc)
        try:
            supabase.table("artifacts").update({"extraction_status": "failed"}).eq(
                "id", artifact_id
            ).execute()
        except Exception:
            pass


def index_material(supabase: Client, artifact: dict) -> None:
    """Background task: chunk + embed one artifact.

    Only indexes text-extractable types (pdf, word, text).
    Skips code files (python, notebook) — not useful for RAG text search.
    """
    sp = artifact.get("storage_path")
    ft = artifact.get("file_type", "pdf")
    # url has no file; python/notebook are code — skip RAG indexing
    if not sp or ft in ("url", "python", "notebook"):
        return
    try:
        from app.services.retrieval.indexing import process_artifact

        process_artifact(
            supabase,
            artifact["id"],
            artifact["course_id"],
            artifact["file_name"],
            ft,
            sp,
        )
    except Exception:
        logger.exception("Indexing failed for material %s", artifact["id"])
