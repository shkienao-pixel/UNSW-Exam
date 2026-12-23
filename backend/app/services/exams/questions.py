"""Normalize multiple choice options and join questions that cross paper pages."""

from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)


def _extract_inline_mcq_options(question_text: str) -> tuple[str, list[str] | None]:
    """Try to recover MCQ options if the parser embedded them into question_text."""
    import re

    text = (question_text or "").replace("\r\n", "\n")
    if not text.strip():
        return question_text, None

    pattern = re.compile(
        r"(?:^|\n)\s*(?:\(?([A-D])\)?[.)])\s*(.+?)(?=(?:\n\s*\(?[A-D]\)?[.)]\s*)|\Z)",
        re.S,
    )
    matches = list(pattern.finditer(text))
    if len(matches) < 4:
        return question_text, None

    ordered = sorted(matches, key=lambda m: m.start())
    labels = [m.group(1).upper() for m in ordered[:4]]
    if labels != ["A", "B", "C", "D"]:
        return question_text, None

    options = [" ".join(m.group(2).split()) for m in ordered[:4]]
    stem = text[: ordered[0].start()].strip()
    return stem or question_text, options


def _normalize_past_exam_question(q: dict[str, Any]) -> dict[str, Any]:
    """Repair imperfect OCR/vision output before storing."""
    import re

    row = dict(q)
    q_type = row.get("question_type", "short_answer")
    row["question_text"] = str(row.get("question_text", "")).strip()
    lines = [line.strip() for line in row["question_text"].splitlines() if line.strip()]
    head_line = lines[0] if lines else row["question_text"]

    mcq_phrase = re.search(
        (
            r"\b(which|what)\s+(?:(?:one\s+)?of\s+)?the\s+following\b"
            r"|\bwhich statement\b"
            r"|\bwhich option\b"
            r"|\bbest describes?\b"
            r"|\bbest matches?\b"
            r"|\bmost likely\b"
            r"|\b(?:is|are)\s+incorrect\b"
            r"|\b(?:is|are)\s+correct\b"
        ),
        row["question_text"],
        re.I,
    )
    structured_mcq_stem = bool(
        re.search(
            r"\bfollowing\s+(algorithm|kernel|filter|matrix|diagram|figure|table)\b",
            head_line,
            re.I,
        )
        and (
            head_line.rstrip().endswith(":")
            or any(re.match(r"step\s*\d+\s*:", line, re.I) for line in lines[1:])
        )
    )

    stem, parsed = _extract_inline_mcq_options(row["question_text"])
    if q_type != "mcq" and (parsed or mcq_phrase or structured_mcq_stem):
        q_type = "mcq"
        row["question_type"] = "mcq"

    if q_type == "mcq":
        options = row.get("options")
        options = (
            [str(opt).strip() for opt in options if opt and str(opt).strip()]
            if isinstance(options, list)
            else []
        )
        if parsed:
            row["question_text"] = stem
            if len(options) < 4:
                options = parsed
        answer = (str(row.get("correct_answer") or "")).strip()
        letter = re.match(r"^\(?([a-d])(?:[.)、:：]\s*|$)", answer, re.I)
        if letter:
            row["correct_answer"] = letter[1].upper()
        elif answer and answer in options[:4]:
            row["correct_answer"] = "ABCD"[options.index(answer)]
        row["options"] = options[:4] if options else None

    return row


def _merge_cross_page_questions(questions: list[dict]) -> list[dict]:
    """Merge questions that GPT flagged as cross-page continuations.

    When q[i].continues_to_next=True and q[i+1].continues_from_prev=True,
    append q[i+1]'s text to q[i] and drop q[i+1].
    Re-sequence question_index after merging.
    """
    if not questions:
        return questions

    merged: list[dict] = []
    i = 0
    while i < len(questions):
        q = dict(questions[i])
        # While current question says it continues AND next says it's a continuation — merge
        while (
            q.get("continues_to_next")
            and i + 1 < len(questions)
            and questions[i + 1].get("continues_from_prev")
        ):
            i += 1
            nxt = questions[i]
            q["continues_to_next"] = bool(nxt.get("continues_to_next"))
            q["question_text"] = q["question_text"].rstrip() + "\n" + nxt["question_text"].lstrip()
            # Prefer the visual from whichever half has one
            if not q.get("page_image_url") and nxt.get("page_image_url"):
                q["page_image_url"] = nxt["page_image_url"]
            if not q.get("has_visual") and nxt.get("has_visual"):
                q["has_visual"] = True
            # If continuation part is MCQ, promote type and inherit options
            if nxt.get("question_type") == "mcq":
                q["question_type"] = "mcq"
                if not q.get("options") and nxt.get("options"):
                    q["options"] = nxt["options"]
            # Merge correct_answer if absent on the first part
            if not q.get("correct_answer") and nxt.get("correct_answer"):
                q["correct_answer"] = nxt["correct_answer"]
            logger.debug(
                "_merge_cross_page_questions: merged q%d with continuation", q.get("question_index")
            )
        merged.append(q)
        i += 1

    # Re-sequence question_index starting at 1
    for idx, q in enumerate(merged, 1):
        q["question_index"] = idx
    return merged
