"""Clean text, retain page provenance, and pack slides into bounded passages."""

from __future__ import annotations

import re

_CHUNK_TARGET_TOKENS = 400  # target tokens per chunk
_CHUNK_MAX_TOKENS = 700  # hard max tokens (force-split above this)
_CHUNK_MIN_CHARS = 80  # discard chunks shorter than this (chars)
_CHUNK_OVERLAP_SENTS = 2  # sentences to carry over as overlap
_TINY_SLIDE_TOKENS = 80  # slide smaller than this merges with the next one

# Public aliases used by tests
_CHUNK_MIN = _CHUNK_MIN_CHARS
_CHUNK_MAX = _CHUNK_MAX_TOKENS * 5  # rough token→char upper bound for tests


_CHINESE_RE = re.compile(r"[\u4e00-\u9fff]")
_SENT_SPLIT_RE = re.compile(r"(?<=[.!?。！？…;；])\s*")


_GARBAGE: list[tuple[str, str]] = [
    # Standalone page numbers (e.g., "7", "  12  ")
    (r"(?m)^\s*\d{1,3}\s*$", ""),
    # "Page N of M" or "Slide N/M"
    (r"(?m)^(Page|Slide)\s+\d+\s*(of|/)\s*\d+\s*$", ""),
    # Copyright lines
    (r"(?m)^\s*©.*$", ""),
    # Lines that are just course code + year (repeated slide headers)
    (r"(?m)^(COMP|MATH|ELEC|ENGG)\d{4}[\w\s\-–]*\d{4}\s*$", ""),
    # "UNSW" standalone
    (r"(?m)^\s*UNSW\s*$", ""),
    # Empty page markers from extraction
    (r"\[Page \d+\]\n(?=\[Page \d+\])", ""),
    (r"\[Page \d+\]\n\s*$", ""),
    # Administrative and intro slides
    # Tutor / Lecturer / Instructor lines
    (r"(?mi)^\s*(tutor|lecturer|instructor|demonstrator|coordinator)\s*[:\-–]\s*.{0,80}$", ""),
    # Duration / Hours lines (e.g. "Duration: 2 hours", "时长：2小时")
    (r"(?mi)^\s*(duration|时长|class\s+hours?|lecture\s+hours?)\s*[:\-–]\s*.{0,60}$", ""),
    # "Credits:", "Units:", "UoC:" lines
    (r"(?mi)^\s*(credits?|units?\s*of\s*credit|uoc)\s*[:\-–]\s*.{0,40}$", ""),
    # Exam/assessment schedule lines
    (
        r"(?mi)^\s*(final\s+exam|mid.?term|quiz|assignment|assessment)\s*(date|due|schedule|worth)\s*[:\-–]?.{0,80}$",
        "",
    ),
    # "Welcome to / Introduction to COMPXXXX" slide titles
    (r"(?mi)^(welcome\s+to|introduction\s+to)\s+(comp|math|elec|engg)\d{4}.*$", ""),
]


def clean_text(text: str) -> str:
    for pattern, repl in _GARBAGE:
        text = re.sub(pattern, repl, text, flags=re.MULTILINE)
    # Collapse 3+ blank lines → 2
    text = re.sub(r"\n{3,}", "\n\n", text)
    # Collapse 3+ spaces/tabs → 1 space (preserve newlines)
    text = re.sub(r"[ \t]{3,}", " ", text)
    return text.strip()


def _approx_tokens(text: str) -> int:
    """Approximate token count without tiktoken.
    CJK chars ≈ 2 tokens each; all other chars ≈ 0.3 tokens each.
    Accurate to within ~20% for mixed Chinese/English lecture content.
    """
    cjk = len(re.findall(r"[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]", text))
    return int(cjk * 2 + (len(text) - cjk) * 0.3)


def _split_sentences(text: str) -> list[str]:
    """Split text into sentences at punctuation boundaries."""
    parts = _SENT_SPLIT_RE.split(text)
    return [s.strip() for s in parts if s.strip()]


def _parse_pages(text: str) -> list[tuple[int, str]]:
    """Split text into (page_num, content) pairs using [Page N] markers.
    Returns [(0, full_text)] when no markers are present (e.g. Word / plain text).
    """
    parts = re.split(r"\[Page (\d+)\]\n?", text)
    pages: list[tuple[int, str]] = []
    for i in range(1, len(parts) - 1, 2):
        content = parts[i + 1].strip() if i + 1 < len(parts) else ""
        if content:
            pages.append((int(parts[i]), content))
    if not pages and parts[0].strip():
        pages.append((0, parts[0].strip()))
    return pages


def _split_long(sent: str, budget: int):
    """Bound OCR dumps, formulas and paragraphs without sentence delimiters."""
    # Avoid estimating the whole unconsumed tail at every split.
    start = 0
    while start < len(sent):
        low, high = start + 1, min(len(sent), start + budget * 4)
        if _approx_tokens(sent[start:high]) <= budget:
            low = high
        else:
            while low < high:
                middle = (low + high + 1) // 2
                if _approx_tokens(sent[start:middle]) > budget:
                    high = middle - 1
                else:
                    low = middle
        if low < len(sent):
            space = sent.rfind(" ", start + (low - start) // 2, low)
            if space > start:
                low = space
            if len(sent) - low < _CHUNK_MIN_CHARS:
                low = max(start + 1, len(sent) - _CHUNK_MIN_CHARS)
        piece = sent[start:low].strip()
        if piece:
            yield piece
        start = low


def _sentences_to_chunks(
    sentences: list[str], target_tok: int, max_tok: int, overlap: int
) -> list[str]:
    """Keep useful overlap only when it fits with the next sentence."""
    chunks = []
    buffer: list[str] = []
    size = 0
    for sentence in sentences:
        for piece in _split_long(sentence, max_tok):
            tokens = _approx_tokens(piece)
            if buffer and size + tokens + 1 > target_tok:
                chunks.append(" ".join(buffer))
                buffer = buffer[-overlap:] if overlap else []
                while buffer and _approx_tokens(" ".join([*buffer, piece])) > max_tok:
                    buffer.pop(0)
                size = _approx_tokens(" ".join(buffer))
            buffer.append(piece)
            size += tokens + 1
    if buffer:
        chunks.append(" ".join(buffer))
    return chunks


def chunk_pages(text: str) -> list[tuple[str, int]]:
    """Slide-boundary-aware chunking with sentence-level splitting and overlap.

    Returns list of (chunk_text, page_num) tuples.

    Strategy:
      1. Split by [Page N] markers — each page = one slide in a lecture PDF.
      2. Merge consecutive *tiny* slides (< _TINY_SLIDE_TOKENS) into the next
         slide to avoid orphan title-only chunks.
      3. Keep each proper slide as its own chunk (no cross-slide merging).
      4. Split large slides at sentence boundaries with sentence-level overlap.
      5. Prepend [Slide N] prefix so the LLM has positional context.
    """
    pages = _parse_pages(text)
    if not pages:
        return []

    groups: list[tuple[int, str]] = []
    cur_page, cur_text = pages[0]
    cur_tok = _approx_tokens(cur_text)

    for page_num, page_text in pages[1:]:
        page_tok = _approx_tokens(page_text)
        if cur_tok <= _TINY_SLIDE_TOKENS:
            # Current group is just a title slide — absorb it into the next
            cur_text = cur_text + "\n\n" + page_text
            cur_tok += page_tok
        else:
            groups.append((cur_page, cur_text))
            cur_page, cur_text, cur_tok = page_num, page_text, page_tok
    groups.append((cur_page, cur_text))

    result: list[tuple[str, int]] = []
    for page_num, group_text in groups:
        prefix = f"[Slide {page_num}]\n" if page_num > 0 else ""
        group_tok = _approx_tokens(group_text)

        budget = _CHUNK_MAX_TOKENS - _approx_tokens(prefix) - 1
        if group_tok <= budget:
            chunk = (prefix + group_text).strip()
            if len(chunk) >= _CHUNK_MIN_CHARS:
                result.append((chunk, page_num))
        else:
            # Large slide: split at sentence boundaries with overlap
            sents = _split_sentences(group_text)
            sub_chunks = _sentences_to_chunks(
                sents,
                _CHUNK_TARGET_TOKENS,
                budget,
                _CHUNK_OVERLAP_SENTS,
            )
            for sub in sub_chunks:
                chunk = (prefix + sub).strip()
                if len(chunk) >= _CHUNK_MIN_CHARS:
                    result.append((chunk, page_num))

    return result


def is_chinese(text: str) -> bool:
    cjk = len(_CHINESE_RE.findall(text))
    return cjk > max(1, len(text) * 0.1)
