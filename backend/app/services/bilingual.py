"""Shared answer notation stored in existing text fields, never in choice keys."""

from __future__ import annotations

TUTOR_ANSWER_RULE = """Regardless of the question language, use Markdown with both headings
on their own lines in this order. Give a complete answer under each heading.
【English】
Start with an exam-ready conclusion in English, then explain the reasoning.
【中文】
Repeat the full conclusion and reasoning in Simplified Chinese. Keep key English terminology.
Preserve the same facts, symbols, units, code and numbers across both versions."""


def pair(english: str, chinese: str) -> str:
    return f"【English】\n{english.strip()}\n\n【中文】\n{chinese.strip()}"


def answer_rule(fields: str) -> str:
    """One JSON string per field. No schema change, even for older API consumers."""
    return (
        f"Write {fields} as a bilingual string in exactly this form: "
        r'"【English】\n<concise exam-ready answer in English>\n\n【中文】\n<完整对应的简体中文解答>". '
        "Use the same reasoning, conclusions, numbers, symbols, code and units in both versions. "
        "Retain key English terminology in the Chinese version. Do not reveal answers in questions. "
        "Do not translate or append text to option keys, IDs or file names.\n"
    )


def choice_feedback(key: str, correct: bool) -> str:
    if correct:
        return pair("Correct.", "回答正确！")
    return pair(f"The correct answer is {key}.", f"正确答案是 {key}。")
