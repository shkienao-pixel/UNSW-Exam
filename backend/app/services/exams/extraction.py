"""Extract a stored paper, preferring an existing result and then a content-hash match."""

from __future__ import annotations

import json
import logging

from supabase import Client

from app.services.bilingual import answer_rule
from app.services.generate_service import _chat, _extract_json, _raw_extract
from app.services.study_models import StudyModel

from .questions import _normalize_past_exam_question
from .vision import (
    _extract_questions_vision,
    _has_significant_images,
    _repair_missing_mcq_options,
)

logger = logging.getLogger(__name__)

_MAX_PDF_CHARS = 80_000
_MIN_TEXT_LEN = 100  # below this, treat PDF as scanned and use Vision


def _insert_past_exam_questions(
    supabase: Client, questions: list[dict], course_id: str, artifact_id: int
) -> list[dict]:
    """Build rows and insert past_exam questions into exam_questions table."""
    rows = []
    for q in questions:
        if not isinstance(q, dict):
            continue
        q = _normalize_past_exam_question(q)
        if not q.get("question_text"):
            continue
        rows.append(
            {
                "course_id": course_id,
                "artifact_id": artifact_id,
                "source_type": "past_exam",
                "question_type": q.get("question_type", "short_answer"),
                "question_index": int(q.get("question_index", 0)),
                "question_text": str(q.get("question_text", "")),
                "options": q.get("options") if q.get("question_type") == "mcq" else None,
                "correct_answer": q.get("correct_answer"),
                "explanation": q.get("explanation"),
                "mock_session_id": None,
                "page_image_url": q.get("page_image_url"),
                "has_visual": bool(q.get("has_visual", False)),
            }
        )
    if not rows:
        return []
    try:
        result = supabase.table("exam_questions").insert(rows).execute()
        logger.info(
            "_insert_past_exam_questions: inserted %d for artifact %s",
            len(result.data or []),
            artifact_id,
        )
        return result.data or []
    except Exception as exc:
        logger.error(
            "_insert_past_exam_questions: DB insert failed for artifact %s: %s", artifact_id, exc
        )
        return []


def extract_questions_from_artifact(
    supabase: Client,
    artifact_id: int,
    course_id: str,
    model: StudyModel,
) -> list[dict]:
    """Extract questions from a past_exam artifact into exam_questions table.

    Idempotent: if questions already exist for this artifact_id, returns them directly.
    """
    existing = (
        supabase.table("exam_questions")
        .select("id")
        .eq("artifact_id", artifact_id)
        .limit(1)
        .execute()
        .data
    )
    if existing:
        rows = (
            supabase.table("exam_questions")
            .select("*")
            .eq("artifact_id", artifact_id)
            .order("question_index")
            .execute()
            .data
        )
        return rows or []

    art_rows = (
        supabase.table("artifacts")
        .select("storage_path, file_type, file_name, file_hash")
        .eq("id", artifact_id)
        .eq("course_id", course_id)
        .execute()
        .data
    )
    if not art_rows:
        logger.warning("extract_questions: artifact %s not found", artifact_id)
        return []

    art = art_rows[0]
    sp = art.get("storage_path")
    ft = art.get("file_type", "pdf")
    if not sp or ft not in ("pdf", "word", "text"):
        logger.warning(
            "extract_questions: unsupported file type %s for artifact %s", ft, artifact_id
        )
        return []

    # Hash cache: if another artifact with the same file_hash already has questions, copy them
    file_hash = art.get("file_hash")
    if file_hash:
        donor_rows = (
            supabase.table("artifacts")
            .select("id")
            .eq("file_hash", file_hash)
            .eq("doc_type", "past_exam")
            .eq("status", "approved")
            .neq("id", artifact_id)
            .execute()
            .data
            or []
        )
        for donor in donor_rows:
            donor_id = donor["id"]
            source_qs = (
                supabase.table("exam_questions")
                .select("*")
                .eq("artifact_id", donor_id)
                .eq("source_type", "past_exam")
                .order("question_index")
                .execute()
                .data
                or []
            )
            # Cropped images are stored under the original artifact. Re-extract
            # visual papers so deleting a donor cannot break the new copy.
            if source_qs and not any(q.get("page_image_url") for q in source_qs):
                copies = []
                for q in source_qs:
                    row = {k: v for k, v in q.items() if k not in ("id", "created_at")}
                    row["artifact_id"] = artifact_id
                    row["course_id"] = course_id
                    copies.append(row)
                try:
                    result = supabase.table("exam_questions").insert(copies).execute()
                    logger.info(
                        "extract_questions: hash-cache hit — copied %d questions from artifact %s to %s",
                        len(result.data or []),
                        donor_id,
                        artifact_id,
                    )
                    return result.data or []
                except Exception as exc:
                    logger.warning("extract_questions: hash-cache copy failed: %s", exc)
                    # Fall through to normal extraction

    from app.services.artifact_service import download_artifact_bytes

    try:
        data = download_artifact_bytes(supabase, sp)
    except Exception as exc:
        logger.error("extract_questions: download failed for artifact %s: %s", artifact_id, exc)
        return []

    # For PDF: try text extraction first; use Vision if scanned OR has embedded images (figures/diagrams)
    if ft == "pdf":
        text = _raw_extract(ft, data)
        use_vision = len(text.strip()) < _MIN_TEXT_LEN
        if not use_vision:
            try:
                import pymupdf as _fitz

                with _fitz.open(stream=data, filetype="pdf") as _doc:
                    use_vision = _has_significant_images(_doc)
                if use_vision:
                    logger.info(
                        "extract_questions: artifact %s has significant embedded images, using a vision model",
                        artifact_id,
                    )
            except Exception:
                pass
        if use_vision:
            try:
                questions = _extract_questions_vision(data, model, supabase, artifact_id)
            except Exception as exc:
                logger.error(
                    "extract_questions: Vision failed for artifact %s: %s", artifact_id, exc
                )
                return []
            if not questions:
                logger.warning(
                    "extract_questions: no questions from Vision for artifact %s", artifact_id
                )
                return []
            return _insert_past_exam_questions(supabase, questions, course_id, artifact_id)
    else:
        text = _raw_extract(ft, data)

    if not text.strip():
        return []

    if len(text) > _MAX_PDF_CHARS:
        text = text[:_MAX_PDF_CHARS]

    system = (
        "You are an expert exam paper parser. Extract ALL questions from the provided past exam paper.\n\n"
        "Rules:\n"
        "1. Extract questions exactly as written — do NOT rephrase or simplify.\n"
        '2. Classify each question as "mcq" (has multiple-choice options labeled A/B/C/D, (A)/(B)/(C)/(D), or similar) '
        'or "short_answer" (any other type: written answer, calculation, essay, etc.).\n'
        '3. For MCQ: extract all options as plain text (strip leading labels like "A.", "(A)", "A)" etc.).\n'
        "   Always set correct_answer to the correct option letter (A/B/C/D):\n"
        "   - If an answer key is present in the paper, use it.\n"
        "   - Otherwise, use your knowledge to determine the correct answer.\n"
        "   Never leave correct_answer as null for MCQ.\n"
        f"{answer_rule('non-null short_answer references and explanations')}"
        "4. For short_answer: provide a concise reference answer if clearly inferable from context; otherwise null.\n"
        "5. Preserve original question ordering with question_index starting at 1.\n"
        "6. Return ONLY a raw JSON array — no markdown fences, no extra text.\n\n"
        "Output format:\n"
        '[{"question_index":1,"question_type":"mcq",'
        '"question_text":"...","options":["opt","opt","opt","opt"],'
        '"correct_answer":"A","explanation":"..."},'
        '{"question_index":2,"question_type":"short_answer",'
        '"question_text":"...","options":null,'
        '"correct_answer":"reference answer or null","explanation":null}]'
    )

    try:
        raw = _chat(system, f"Exam paper content:\n\n{text}", model, temperature=0.1)
    except Exception as exc:
        logger.error("extract_questions: LLM call failed for artifact %s: %s", artifact_id, exc)
        return []

    content_str = _extract_json(raw)
    try:
        questions = json.loads(content_str)
        if not isinstance(questions, list):
            questions = []
    except Exception:
        questions = []

    if not questions:
        logger.warning("extract_questions: no questions parsed for artifact %s", artifact_id)
        return []

    # Repair MCQ questions whose options GPT missed in text extraction
    if ft == "pdf":
        questions = _repair_missing_mcq_options(questions, data, model, supabase, artifact_id)

    return _insert_past_exam_questions(supabase, questions, course_id, artifact_id)
