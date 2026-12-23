"""Batch text marking and individual image marking with bilingual feedback."""

from __future__ import annotations

import json
import logging

from app.services.bilingual import answer_rule
from app.services.generate_service import _extract_json

logger = logging.getLogger(__name__)


def _parse_image_answer(user_ans: str) -> tuple[str | None, str]:
    """Split '[IMG:url]\\n text' into (image_url, text).

    Returns (None, original) if no image marker found.
    """
    import re

    m = re.match(r"^\[IMG:(https?://[^\]]+)\]\n?(.*)", user_ans, re.DOTALL)
    if m:
        return m.group(1), m.group(2).strip()
    return None, user_ans


def _grade_short_answers_batch(
    results: list[dict],
    batch: list[tuple[int, dict, str]],
    openai_key: str,
) -> None:
    """Grade short answer questions in one AI call. Mutates results in-place.

    Answers containing '[IMG:url]' prefix are graded via GPT Vision individually.
    All other answers are batched into a single text call.
    """
    if not batch:
        return

    import re as _re

    _mcq_opt_re = _re.compile(
        r"(?:^|\n)\s*\(?([A-D])\)?[.)]\s*([\s\S]+?)(?=(?:\n\s*\(?[A-D]\)?[.)]\s*)|\Z)",
        _re.MULTILINE,
    )
    letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

    system = (
        "You are a strict but fair exam marker. Grade each numbered student answer.\n"
        "Rules:\n"
        "1. For MCQ (A/B/C/D options shown): use your knowledge to determine the correct option "
        "even if no reference is given. Never say options are missing — they are embedded above.\n"
        "2. Accept conceptually correct answers in either language. Two languages in a reference convey the same solution. Never require a translation from a student.\n"
        "3. If the student's answer is an image, examine it carefully and grade based on what is shown.\n"
        f"4. {answer_rule('each feedback field')}"
        "   - If CORRECT: one sentence in each language confirming why.\n"
        "   - If INCORRECT: in each language, state (a) the correct answer, "
        "(b) why the student's choice is wrong, (c) a concise concept explanation. "
        "Minimum 2 sentences per language for incorrect answers.\n"
        "Return ONLY a raw JSON array in the same order as the input.\n"
        'Format: [{"is_correct": true/false, "feedback": "..."}]'
    )

    from openai import OpenAI

    client = OpenAI(api_key=openai_key, timeout=120.0)

    # Split into vision items (have image) and text items
    vision_items: list[
        tuple[int, int, dict, str, str]
    ] = []  # (batch_idx, result_idx, q, img_url, text)
    text_batch: list[tuple[int, int, dict, str]] = []  # (batch_idx, result_idx, q, user_ans)

    for batch_idx, (result_idx, q, raw_ans) in enumerate(batch):
        img_url, text = _parse_image_answer(raw_ans)
        if img_url:
            vision_items.append((batch_idx, result_idx, q, img_url, text))
        else:
            text_batch.append((batch_idx, result_idx, q, raw_ans))

    def _build_question_context(q: dict, idx: int, user_ans_text: str) -> str:
        ref = q.get("correct_answer") or ""
        options = [str(o).strip() for o in (q.get("options") or []) if str(o).strip()]
        if not options and q.get("question_type") == "mcq":
            text = q.get("question_text") or ""
            matches = _mcq_opt_re.findall(text)
            ordered = sorted(matches, key=lambda m: m[0])
            if len(ordered) >= 4:
                options = [m[1].replace("\n", " ").strip() for m in ordered[:4]]
        opts_text = ""
        if options:
            opts_text = "\nOptions:\n" + "\n".join(
                f"  {letters[i]}. {opt}" for i, opt in enumerate(options[: len(letters)])
            )
        ref_line = f"Reference answer: {ref}" if ref else "Reference answer: use your knowledge"
        return (
            f"[{idx}] Question: {q['question_text']}{opts_text}\n"
            f"{ref_line}\n"
            f"Student answer: {user_ans_text}"
        )

    # ── Grade vision answers one-by-one ───────────────────────────────────────
    for _, result_idx, q, img_url, text in vision_items:
        ctx = _build_question_context(q, 1, text or "(see image below)")
        user_content: list[dict] = [
            {"type": "text", "text": ctx},
            {"type": "image_url", "image_url": {"url": img_url, "detail": "high"}},
        ]
        try:
            resp = client.chat.completions.create(
                model="gpt-4o",
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user_content},
                ],
                temperature=0.1,
            )
            raw = resp.choices[0].message.content or "[]"
            raw = _extract_json(raw)
            graded = json.loads(raw)
            if isinstance(graded, list) and graded and isinstance(graded[0], dict):
                results[result_idx]["is_correct"] = graded[0].get("is_correct")
                results[result_idx]["feedback"] = graded[0].get("feedback", "")
            else:
                results[result_idx]["feedback"] = "AI 批改失败，请自行判断"
        except Exception as exc:
            logger.error("Vision grading failed for result_idx %s: %s", result_idx, exc)
            results[result_idx]["feedback"] = "AI 批改失败，请对照参考答案自行判断"

    if not text_batch:
        return

    # ── Grade text answers in batch ────────────────────────────────────────────
    lines: list[str] = []
    for local_idx, (_, _, q, user_ans) in enumerate(text_batch, 1):
        lines.append(_build_question_context(q, local_idx, user_ans))

    try:
        resp = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": "\n\n".join(lines)},
            ],
            temperature=0.1,
        )
        raw = resp.choices[0].message.content or "[]"
    except Exception as exc:
        logger.error("AI short-answer grading failed: %s", exc)
        for _, result_idx, q, _ in text_batch:
            results[result_idx]["feedback"] = (
                "AI 批改失败，请对照参考答案自行判断"
                if q.get("correct_answer")
                else "此题无参考答案，请自行对照教材"
            )
        return

    raw = _extract_json(raw)
    try:
        graded = json.loads(raw)
        if not isinstance(graded, list):
            graded = []
    except Exception:
        graded = []

    for i, (_, result_idx, q, _) in enumerate(text_batch):
        if i < len(graded) and isinstance(graded[i], dict):
            results[result_idx]["is_correct"] = graded[i].get("is_correct")
            results[result_idx]["feedback"] = graded[i].get("feedback", "")
        else:
            results[result_idx]["feedback"] = (
                "AI 批改失败，请自行判断"
                if q.get("correct_answer")
                else "此题无参考答案，请自行对照教材"
            )
