"""Shared answer notation stored in existing text fields, never in choice keys."""

from __future__ import annotations

CHINESE_STYLE = (
    "Write fluent Simplified Chinese that a student could read without the English section. "
    "Translate technical nouns. For one or two key terms give the Chinese first and the English "
    "in parentheses once, e.g. 残差（residual）. Use just the Chinese form afterwards. "
    "Preserve standard acronyms, code, symbols, class labels, formulas, and units."
)

TUTOR_ANSWER_RULE = f"""Regardless of the question language, use Markdown with both headings
on their own lines in this order. Start at the first heading, with no preamble or extra headings.
Write each heading exactly once. Give a complete answer under each heading.
【English】
Start with an exam-ready conclusion in English, then explain the reasoning.
【中文】
Repeat the full conclusion and reasoning in Simplified Chinese. {CHINESE_STYLE}
Preserve the same facts, symbols, units, code and numbers across both versions."""


def pair(english: str, chinese: str) -> str:
    return f"【English】\n{english.strip()}\n\n【中文】\n{chinese.strip()}"


def answer_rule(fields: str) -> str:
    """One JSON string per field. No schema change, even for older API consumers."""
    return (
        f"Write {fields} as a bilingual string in exactly this form: "
        r'"【English】\n<concise exam-ready answer in English>\n\n【中文】\n<完整对应的简体中文解答>". '
        "Use the same reasoning, conclusions, numbers, symbols, code and units in both versions. "
        f"{CHINESE_STYLE} Do not reveal answers in questions. "
        "Do not translate or append text to option keys, IDs or file names.\n"
    )


def choice_feedback(key: str, correct: bool) -> str:
    if correct:
        return pair("Correct.", "回答正确！")
    return pair(f"The correct answer is {key}.", f"正确答案是 {key}。")


def split_pair(value: str) -> tuple[str, str]:
    """Require two populated, usable answer sections before saving generated content."""
    import re

    if not isinstance(value, str):
        raise ValueError("Missing bilingual answer")
    # Markdown decoration is common with streamed models. Normalise headings only,
    # never silently treat a missing language or a repeated section as a complete answer.
    for title, aliases in (
        ("English", r"English(?: answer)?|英文(?:答案)?"),
        ("中文", r"中文(?:解答|答案|解析)?|简体中文|(?:Simplified )?Chinese(?: answer)?"),
    ):
        value = re.sub(
            rf"^[ \t]*(?:#{{1,6}}[ \t]*)?(?:\*\*)?(?:【(?:{aliases})】|\[(?:{aliases})\]|(?:{aliases})(?=[ \t]*(?:[：:]|\*\*|$)))[：:]?(?:\*\*)?[：:]?[ \t]*",
            f"【{title}】",
            value,
            flags=re.M | re.I,
        )
    parts = re.fullmatch(r"\s*【English】(.+?)【中文】(.+?)\s*", value, re.S)
    if not parts or value.count("【English】") != 1 or value.count("【中文】") != 1:
        raise ValueError("Expected one English and one Chinese answer")
    en, zh = (item.strip() for item in parts.groups())
    if not re.search("[A-Za-z]{2,}", en) or not re.search(r"[\u3400-\u9fff]", zh) or en == zh:
        raise ValueError("An answer is missing or in the wrong language")
    return en, zh
