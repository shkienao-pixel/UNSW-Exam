"""Recognize scanned papers and repair missing choices in text extractions."""

from __future__ import annotations

import json
import logging

from supabase import Client

from app.services.bilingual import answer_rule
from app.services.generate_service import _extract_json

from .pages import _upload_page_image
from .questions import _merge_cross_page_questions, _normalize_past_exam_question

logger = logging.getLogger(__name__)

_SIGNIFICANT_IMAGE_PX = (
    100  # images smaller than this in either dimension are ignored (logos/icons)
)
_MAX_VISION_PAGES = 50  # safety cap — prevents runaway API cost on very long PDFs

_VISION_SYSTEM = (
    "You are an expert university exam paper parser.\n"
    "Analyze this exam page image and return a JSON object with two fields.\n\n"
    'Field 1 — "questions": array of question objects on this page.\n'
    "  Rules:\n"
    "  1. Extract questions exactly as written — do NOT rephrase.\n"
    '  2. Classify each as "mcq" (has multiple-choice options labeled A/B/C/D, (A)/(B)/(C)/(D), or similar) or "short_answer" (everything else).\n'
    '  3. For MCQ: list options as plain text (strip any leading label like "A.", "(A)", "A)" etc.).\n'
    "     Always set correct_answer to the correct option letter (A/B/C/D):\n"
    "     - If an answer key is visible on the page, use it.\n"
    "     - Otherwise, use your knowledge to determine the correct answer.\n"
    "     Never leave correct_answer as null for MCQ.\n"
    f"{answer_rule('non-null short-answer correct_answer and non-null explanation fields')}"
    "     Preserve the original question and option wording. Keep missing fields null.\n"
    "  4. For short_answer: set correct_answer to a concise reference answer if clearly shown or inferable; otherwise null.\n"
    "  5. If this page has NO questions (cover page, instructions only), return an empty array [].\n"
    "  6. MULTI-PART QUESTIONS: If a question has sub-parts labeled (a)(b)(c) or (i)(ii)(iii) or similar,\n"
    "     treat the ENTIRE question including ALL sub-parts as ONE question object.\n"
    "     Include every sub-part verbatim in question_text. Do NOT split sub-parts into separate questions.\n"
    "  7. CROSS-PAGE QUESTIONS:\n"
    "     - Set continues_from_prev=true if this question is a continuation from the previous page\n"
    "       (i.e. its numbering or text implies it started on the prior page).\n"
    "     - Set continues_to_next=true if this question is clearly not finished\n"
    "       (text is cut off, or sub-parts continue beyond this page).\n"
    "  8. Set has_visual=true ONLY if the question contains a diagram, figure, graph, table, or equation image that is ESSENTIAL to answer it.\n"
    "  9. When has_visual=true, provide visual_y_start_pct and visual_y_end_pct (0–100, % from top of page):\n"
    "     - Cover ONLY the visual element(s), NOT the question text.\n"
    "     - Extend 2–3% above and below the visual element to avoid clipping.\n"
    "     - If multiple visuals belong to one question, span all of them in a single range.\n"
    "  10. For MCQ questions, ALWAYS extract all answer options even if they appear below a figure or table.\n"
    "      If the question stem is visible but the A/B/C/D options are not on this page, set continues_to_next=true.\n"
    "      NEVER classify a question as MCQ if you cannot see at least 4 options — use short_answer instead.\n\n"
    'Field 2 — "page_has_visual": boolean — true if the page contains ANY visual element.\n\n'
    "Return ONLY a raw JSON object — no markdown fences, no extra text.\n"
    'Format: {"page_has_visual": true/false, "questions": [{"question_index":1,"question_type":"mcq",'
    '"question_text":"...","options":["opt","opt","opt","opt"],'
    '"correct_answer":"A","explanation":null,"has_visual":false,'
    '"visual_y_start_pct":null,"visual_y_end_pct":null,'
    '"continues_from_prev":false,"continues_to_next":false}, ...]}'
)


def _has_significant_images(doc) -> bool:
    """Return True if any page contains an embedded image larger than _SIGNIFICANT_IMAGE_PX × _SIGNIFICANT_IMAGE_PX.

    Filters out page decorations (logos, watermarks, icons) which are typically <100×100 px.
    """
    for page in doc:
        for img in page.get_images(full=True):
            w, h = img[2], img[3]  # pixel dimensions of the stored image
            if w > _SIGNIFICANT_IMAGE_PX and h > _SIGNIFICANT_IMAGE_PX:
                return True
    return False


def _repair_missing_mcq_options(
    questions: list[dict],
    pdf_data: bytes,
    openai_key: str,
    supabase: Client,
    artifact_id: int,
) -> list[dict]:
    """For text-extracted MCQ questions with < 4 options: locate the page via fitz,
    render it as an image, and call GPT Vision to recover the options.
    If Vision also fails, attach the full page image so users can see the original.
    """
    import base64

    import pymupdf as fitz

    broken = [
        (i, q)
        for i, q in enumerate(questions)
        if q.get("question_type") == "mcq" and len(q.get("options") or []) < 4
    ]
    if not broken:
        return questions

    try:
        doc = fitz.open(stream=pdf_data, filetype="pdf")
    except Exception:
        return questions

    with doc:
        mat = fitz.Matrix(1.5, 1.5)
        page_texts = [doc[p].get_text() for p in range(len(doc))]

        from openai import OpenAI

        client = OpenAI(api_key=openai_key, timeout=60.0)

        result = list(questions)
        for q_idx, q in broken:
            stem = (q.get("question_text") or "")[:80].strip()
            # Find which page contains this question's first ~40 chars
            found_page: int | None = None
            for page_num, ptext in enumerate(page_texts):
                if stem[:40] in ptext:
                    found_page = page_num
                    break

            if found_page is None:
                logger.debug(
                    "_repair_missing_mcq_options: could not locate q%d in PDF",
                    q.get("question_index"),
                )
                continue

            pix = doc[found_page].get_pixmap(matrix=mat)
            b64 = base64.b64encode(pix.tobytes("png")).decode()
            full_page_jpeg = pix.tobytes("jpeg", 88)

            # If options might be on the next page, also render it and ask GPT to look at both
            next_page_b64: str | None = None
            if found_page + 1 < len(doc):
                nxt_pix = doc[found_page + 1].get_pixmap(matrix=mat)
                next_page_b64 = base64.b64encode(nxt_pix.tobytes("png")).decode()

            system = (
                "You are an expert exam parser. A multiple-choice question's options are missing from our text extraction.\n"
                f'The question stem is:\n"""{stem}"""\n\n'
                "Look at the exam page image(s) and extract ONLY the 4 answer options for this specific question.\n"
                "Return ONLY a raw JSON array of exactly 4 strings — no labels like A/B/C/D, no markdown.\n"
                'Example: ["First option text", "Second option text", "Third option text", "Fourth option text"]\n'
                "If you cannot find 4 options, return []."
            )
            user_content: list[dict] = [
                {
                    "type": "image_url",
                    "image_url": {"url": f"data:image/png;base64,{b64}", "detail": "high"},
                },
            ]
            if next_page_b64:
                user_content.append(
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": f"data:image/png;base64,{next_page_b64}",
                            "detail": "high",
                        },
                    },
                )

            try:
                resp = client.chat.completions.create(
                    model="gpt-5.4",
                    messages=[
                        {"role": "system", "content": system},
                        {"role": "user", "content": user_content},
                    ],
                    max_completion_tokens=512,
                    temperature=0.1,
                )
                raw = _extract_json(resp.choices[0].message.content or "[]")
                opts = json.loads(raw) if raw else []
                if isinstance(opts, list) and len(opts) >= 4:
                    result[q_idx] = {**q, "options": [str(o).strip() for o in opts[:4]]}
                    logger.info(
                        "_repair_missing_mcq_options: recovered options for q%d via Vision",
                        q.get("question_index"),
                    )
                else:
                    # Vision couldn't find options either — attach full page image as reference
                    url = _upload_page_image(
                        supabase,
                        full_page_jpeg,
                        artifact_id,
                        found_page,
                        q.get("question_index", 0),
                    )
                    if url:
                        result[q_idx] = {**q, "page_image_url": url}
                    logger.debug(
                        "_repair_missing_mcq_options: Vision found no options for q%d, attached page image",
                        q.get("question_index"),
                    )
            except Exception as exc:
                logger.warning(
                    "_repair_missing_mcq_options: Vision call failed for q%d: %s",
                    q.get("question_index"),
                    exc,
                )

    return result


def _extract_questions_vision(
    data: bytes, openai_key: str, supabase: Client, artifact_id: int
) -> list[dict]:
    """Convert each PDF page to image, send to gpt-5.4 Vision.

    gpt-5.4 returns has_visual + questions per page.
    Attach each visual area to its question and use the full page for incomplete choices.
    """
    import base64

    import pymupdf as fitz

    with fitz.open(stream=data, filetype="pdf") as doc:
        total_pages = len(doc)
        if total_pages > _MAX_VISION_PAGES:
            logger.warning(
                "_extract_questions_vision: artifact %s has %d pages, capping at %d",
                artifact_id,
                total_pages,
                _MAX_VISION_PAGES,
            )
            total_pages = _MAX_VISION_PAGES
        all_questions: list[dict] = []
        global_index = 1

        from openai import OpenAI

        client = OpenAI(api_key=openai_key, timeout=180.0)

        for page_num in range(total_pages):
            page = doc[page_num]
            mat = fitz.Matrix(1.5, 1.5)  # 108 DPI — sufficient for Vision, 40% smaller than 2x
            pix = page.get_pixmap(matrix=mat)
            b64 = base64.b64encode(pix.tobytes("png")).decode()
            full_page_jpeg = pix.tobytes("jpeg", 88)

            try:
                resp = client.chat.completions.create(
                    model="gpt-5.4",
                    messages=[
                        {"role": "system", "content": _VISION_SYSTEM},
                        {
                            "role": "user",
                            "content": [
                                {
                                    "type": "image_url",
                                    "image_url": {
                                        "url": f"data:image/png;base64,{b64}",
                                        "detail": "high",
                                    },
                                },
                            ],
                        },
                    ],
                    max_completion_tokens=4096,
                    temperature=0.1,
                )
                raw = resp.choices[0].message.content or "{}"
                raw = _extract_json(raw)
                parsed = json.loads(raw) if raw else {}
                page_has_visual: bool = bool(parsed.get("page_has_visual", False))
                page_qs: list = parsed.get("questions", [])
                if not isinstance(page_qs, list):
                    page_qs = []
            except Exception as exc:
                logger.warning("_extract_questions_vision: page %d failed: %s", page_num + 1, exc)
                page_has_visual = False
                page_qs = []

            page_rect = page.rect  # page size in points
            page_h_pt = page_rect.height
            page_w_pt = page_rect.width
            pad_pt = 10.0  # small padding around the visual element only
            for q in page_qs:
                if not isinstance(q, dict):
                    continue
                q = _normalize_past_exam_question(q)
                if not q.get("question_text"):
                    continue
                q_image_url: str | None = None
                if q.get("has_visual") and page_has_visual:
                    try:
                        v_start = float(q.get("visual_y_start_pct"))
                        v_end = float(q.get("visual_y_end_pct"))
                    except (ValueError, TypeError):
                        v_start = v_end = 0
                    if not 0 <= v_start < v_end <= 100:
                        # A full page keeps the diagram usable when model coordinates are missing.
                        q_image_url = _upload_page_image(
                            supabase, full_page_jpeg, artifact_id, page_num, global_index
                        )
                    else:
                        y_start_pt = max(0.0, float(v_start) / 100.0 * page_h_pt - pad_pt)
                        y_end_pt = min(page_h_pt, float(v_end) / 100.0 * page_h_pt + pad_pt)
                        clip = fitz.Rect(0, y_start_pt, page_w_pt, y_end_pt)
                        crop_pix = page.get_pixmap(matrix=mat, clip=clip)
                        crop_jpeg = crop_pix.tobytes("jpeg", 88)
                        mcq_options = q.get("options") or []
                        image_bytes = (
                            full_page_jpeg
                            if q.get("question_type") == "mcq" and len(mcq_options) < 4
                            else crop_jpeg
                        )
                        q_image_url = _upload_page_image(
                            supabase, image_bytes, artifact_id, page_num, global_index
                        )
                # MCQ with missing options but no visual declared → still attach full page so user can see original
                if (
                    q_image_url is None
                    and q.get("question_type") == "mcq"
                    and len(q.get("options") or []) < 4
                ):
                    q_image_url = _upload_page_image(
                        supabase, full_page_jpeg, artifact_id, page_num, global_index
                    )
                    logger.debug(
                        "_extract_questions_vision: MCQ q%d missing options, attached full-page fallback",
                        global_index,
                    )
                q["question_index"] = global_index
                q["page_image_url"] = q_image_url
                all_questions.append(q)
                global_index += 1
            logger.info(
                "_extract_questions_vision: page %d -> %d questions, page_has_visual=%s",
                page_num + 1,
                len(page_qs),
                page_has_visual,
            )

    return _merge_cross_page_questions(all_questions)
