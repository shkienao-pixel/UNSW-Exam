"""Match the mix, phrasing and visual references of a course's past papers."""

from __future__ import annotations

import json
import logging

from supabase import Client

from app.core.exceptions import AppError
from app.services.bilingual import answer_rule
from app.services.generate_service import _chat, _extract_json

logger = logging.getLogger(__name__)


def _trim_prompt_text(text: str, limit: int = 280) -> str:
    text = " ".join((text or "").split())
    if len(text) <= limit:
        return text
    return text[: limit - 3].rstrip() + "..."


def _build_mock_reference(past_rows: list[dict], num_mcq: int, num_short: int) -> str:
    """Summarize the available past-paper style so mock papers feel less generic."""
    total = len(past_rows)
    mcqs = [row for row in past_rows if row.get("question_type") == "mcq"]
    shorts = [row for row in past_rows if row.get("question_type") != "mcq"]

    paper_map: dict[str, dict[str, int]] = {}
    for row in past_rows:
        paper_key = str(row.get("artifact_id") or "unknown")
        if paper_key not in paper_map:
            paper_map[paper_key] = {"total": 0, "mcq": 0, "short": 0}
        paper_map[paper_key]["total"] += 1
        if row.get("question_type") == "mcq":
            paper_map[paper_key]["mcq"] += 1
        else:
            paper_map[paper_key]["short"] += 1

    paper_lines = [
        f"- Paper {paper_id}: total={stats['total']}, mcq={stats['mcq']}, short={stats['short']}"
        for paper_id, stats in list(paper_map.items())[:6]
    ]

    mcq_examples: list[str] = []
    for idx, row in enumerate(mcqs[: min(16, max(num_mcq * 2, 8))], 1):
        mcq_examples.append(
            f"[MCQ {idx}] Q{row.get('question_index')}: {_trim_prompt_text(row.get('question_text', ''))}"
        )
        options = row.get("options") or []
        if options:
            mcq_examples.append(
                "    options: " + " | ".join(_trim_prompt_text(str(opt), 90) for opt in options[:4])
            )

    short_examples: list[str] = []
    for idx, row in enumerate(shorts[: min(12, max(num_short * 2, 6))], 1):
        short_examples.append(
            f"[SHORT {idx}] Q{row.get('question_index')}: {_trim_prompt_text(row.get('question_text', ''))}"
        )
        if row.get("correct_answer"):
            short_examples.append(
                f"    reference: {_trim_prompt_text(str(row['correct_answer']), 120)}"
            )

    return (
        "Observed paper structure:\n"
        f"- total past questions available: {total}\n"
        f"- mcq available: {len(mcqs)}\n"
        f"- short-answer available: {len(shorts)}\n"
        f"- target output: {num_mcq} mcq + {num_short} short-answer\n"
        + ("\n".join(paper_lines) if paper_lines else "- No per-paper grouping available")
        + "\n\nRepresentative MCQ style:\n"
        + ("\n".join(mcq_examples) if mcq_examples else "- none")
        + "\n\nRepresentative short-answer style:\n"
        + ("\n".join(short_examples) if short_examples else "- none")
    )


def _build_mock_visual_reference(visual_rows: list[dict], target_visual: int) -> str:
    refs: list[str] = []
    for idx, row in enumerate(visual_rows[: min(8, len(visual_rows))], 1):
        refs.append(
            f"[V{idx}] type={row.get('question_type')} "
            f"Q{row.get('question_index')}: {_trim_prompt_text(row.get('question_text', ''), 220)}"
        )
    return (
        f"Visual references available: {len(visual_rows)}\n"
        f"Target visual mock questions: {target_visual}\n"
        "When you want a generated question to use one of these visuals, return visual_ref as V1/V2/... .\n"
        "If a question does not use a visual, return visual_ref as null.\n\n"
        "Available visual references:\n" + ("\n".join(refs) if refs else "- none")
    )


def _normalize_mock_questions(questions: list[dict], num_mcq: int, num_short: int) -> list[dict]:
    """Keep valid generated questions, enforce counts, and re-sequence them."""
    cleaned: list[dict] = []
    mcq_seen = 0
    short_seen = 0

    for row in questions:
        if not isinstance(row, dict) or not str(row.get("correct_answer") or "").strip():
            continue
        q_text = str(row.get("question_text") or "").strip()
        q_type = row.get("question_type", "short_answer")
        if not q_text:
            continue

        if q_type == "mcq":
            options = row.get("options") or []
            if (
                not isinstance(options, list)
                or len(options) < 4
                or mcq_seen >= num_mcq
                or any(not isinstance(opt, str) or not opt.strip() for opt in options[:4])
                or str(row.get("correct_answer")).strip().upper()[:1] not in ("A", "B", "C", "D")
            ):
                continue
            mcq_seen += 1
            cleaned.append(
                {
                    "question_type": "mcq",
                    "question_text": q_text,
                    "options": [str(opt).strip() for opt in options[:4]],
                    "correct_answer": str(row.get("correct_answer", "")).strip().upper()[:1]
                    or None,
                    "explanation": row.get("explanation"),
                    "visual_ref": row.get("visual_ref"),
                }
            )
        else:
            if short_seen >= num_short:
                continue
            short_seen += 1
            cleaned.append(
                {
                    "question_type": "short_answer",
                    "question_text": q_text,
                    "options": None,
                    "correct_answer": row.get("correct_answer"),
                    "explanation": row.get("explanation"),
                    "visual_ref": row.get("visual_ref"),
                }
            )

    ordered = [q for q in cleaned if q["question_type"] == "mcq"] + [
        q for q in cleaned if q["question_type"] == "short_answer"
    ]
    for idx, row in enumerate(ordered, 1):
        row["question_index"] = idx
    return ordered


def paper_mix(past_rows: list[dict], total: int) -> tuple[int, int]:
    """Scale the observed paper mix, including all-MCQ and all-written courses."""
    if not past_rows or total <= 0:
        raise ValueError("A paper and a positive question count are required")
    count = sum(row.get("question_type") == "mcq" for row in past_rows)
    mcqs = round(total * (count / len(past_rows)))
    return mcqs, total - mcqs


def draft_mock_questions(db: Client, course_id: str, params: dict) -> list[dict]:
    """Compose questions using the real paper distribution, without writing any rows.

    Question type distribution is AUTO-DETECTED from past exam rows:
    - If past exams contain only MCQ → num_short forced to 0
    - If past exams contain only short_answer → num_mcq forced to 0
    - Otherwise, scale proportionally to the requested total.
    """
    from app.services.generate_service import _get_openai_key

    openai_key = _get_openai_key(db)

    requested_mcq = int(params.get("num_mcq", 10))
    requested_short = int(params.get("num_short", 5))
    session_id = str(params.get("session_id", ""))

    past_rows = (
        db.table("exam_questions")
        .select(
            "artifact_id, question_index, question_type, question_text, options, correct_answer, has_visual, page_image_url"
        )
        .eq("course_id", course_id)
        .eq("source_type", "past_exam")
        .order("artifact_id", desc=True)
        .order("question_index")
        .limit(80)
        .execute()
        .data
    ) or []

    if not past_rows:
        raise AppError("没有找到往年真题，请先上传并审核 past_exam 类型文件")

    # ── Auto-detect question type distribution ─────────────────────────────────
    total = requested_mcq + requested_short
    num_mcq, num_short = paper_mix(past_rows, total)
    past_sample = _build_mock_reference(past_rows, num_mcq, num_short)
    visual_rows = [row for row in past_rows if row.get("has_visual") and row.get("page_image_url")]
    target_visual = (
        min(len(visual_rows), max(1, min(num_mcq, (num_mcq + num_short) // 4)))
        if visual_rows
        else 0
    )
    visual_sample = (
        _build_mock_visual_reference(visual_rows, target_visual)
        if visual_rows
        else "Visual references available: 0"
    )
    visual_ref_map = {
        f"V{idx}": row for idx, row in enumerate(visual_rows[: min(8, len(visual_rows))], 1)
    }

    type_instruction = ""
    if num_mcq > 0 and num_short == 0:
        type_instruction = (
            f"CRITICAL: The real past exams for this course contain ONLY multiple-choice questions. "
            f"You MUST generate exactly {num_mcq} MCQ and ZERO short-answer questions. "
            "Do NOT add any short-answer or open-ended questions."
        )
    elif num_short > 0 and num_mcq == 0:
        type_instruction = (
            f"CRITICAL: The real past exams for this course contain ONLY short-answer/written questions. "
            f"You MUST generate exactly {num_short} short-answer questions and ZERO MCQ. "
            "Do NOT add any multiple-choice questions."
        )
    else:
        type_instruction = (
            f"Generate exactly {num_mcq} multiple-choice questions and {num_short} short-answer questions, "
            "matching the real exam's question-type distribution shown below."
        )

    system = (
        "You are a careful university exam-paper writer.\n"
        f"{type_instruction}\n\n"
        "Rules:\n"
        "1. Questions must be DIFFERENT from the examples — do NOT copy them.\n"
        "2. Match the voice of the real papers: wording, difficulty, pacing, and distractor style.\n"
        "3. Preserve the course's exam feel, not just the topic coverage.\n"
        f"{answer_rule('every explanation and each short_answer correct_answer')}"
        "Use academic English for questions and options.\n"
        "4. For MCQ: provide exactly 4 options as plain text, one correct answer (A/B/C/D), and a short explanation.\n"
        "5. For short_answer: provide a concise reference answer that a marker could use.\n"
        f"6. If visual references are available, create {target_visual} generated questions that explicitly use one of them.\n"
        "   For those questions set visual_ref to the chosen reference id such as V1. Otherwise set visual_ref to null.\n"
        "   The question must genuinely depend on the referenced visual to answer it.\n"
        f"7. Number sequentially: MCQ first (indices 1–{num_mcq}), "
        f"then short_answer (indices {num_mcq + 1}–{num_mcq + num_short}).\n"
        "8. Return ONLY a raw JSON array — no markdown fences, no extra text.\n\n"
        "Output format:\n"
        '[{"question_index":1,"question_type":"mcq",'
        '"question_text":"...","options":["opt","opt","opt","opt"],'
        '"correct_answer":"A","explanation":"..."},'
        f'{{"question_index":{num_mcq + 1},"question_type":"short_answer",'
        '"question_text":"...","options":null,'
        '"correct_answer":"【English】Answer. 【中文】答案。","explanation":null}]'
    )

    try:
        raw = _chat(
            system,
            "Use the following real-paper evidence as style reference.\n"
            "First infer the common exam voice and structure, then write the new paper.\n\n"
            f"{past_sample}\n\n{visual_sample}\n\n"
            "Additional output rule:\n"
            "Return visual_ref for each generated question. Use null for non-visual questions.\n"
            "If you use a visual reference, set visual_ref to V1/V2/etc and write a question that depends on that visual.",
            openai_key,
            temperature=0.55,
            top_p=0.9,
        )
    except Exception as exc:
        raise AppError("模拟题生成失败，请稍后重试。", 502) from exc

    content_str = _extract_json(raw)
    try:
        questions = json.loads(content_str)
        if not isinstance(questions, list):
            questions = []
    except Exception:
        questions = []

    if not questions:
        raise AppError("AI 未能生成有效题目，请重试")

    questions = _normalize_mock_questions(questions, num_mcq, num_short)

    rows_to_insert = []
    for q in questions:
        if not q.get("question_text"):
            continue
        visual_ref = str(q.get("visual_ref") or "").strip().upper()
        visual_row = visual_ref_map.get(visual_ref) if visual_ref else None
        rows_to_insert.append(
            {
                "course_id": course_id,
                "artifact_id": None,
                "source_type": "mock",
                "question_type": q.get("question_type", "short_answer"),
                "question_index": int(q.get("question_index", 0)),
                "question_text": str(q.get("question_text", "")),
                "options": q.get("options") if q.get("question_type") == "mcq" else None,
                "correct_answer": q.get("correct_answer"),
                "explanation": q.get("explanation"),
                "mock_session_id": session_id,
                "page_image_url": visual_row.get("page_image_url") if visual_row else None,
                "has_visual": bool(visual_row),
            }
        )

    if not rows_to_insert:
        raise AppError("AI 未能生成有效题目，请重试")

    return rows_to_insert
