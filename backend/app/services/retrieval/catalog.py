"""Approved, course-bound material queries and ordered or sampled study context."""

from __future__ import annotations

import random
from typing import Any

from supabase import Client


def get_artifact_ids_by_doc_type(
    supabase: Client,
    course_id: str,
    doc_types: list[str],
) -> list[int]:
    """Return IDs of approved artifacts matching any of the given doc_types.

    Used by RAG routing to build a focused context from semantically-tagged docs.
    Returns an empty list if no matching artifacts exist.
    """
    rows = (
        supabase.table("artifacts")
        .select("id")
        .eq("course_id", course_id)
        .eq("status", "approved")
        .in_("doc_type", doc_types)
        .execute()
    ).data or []
    return [r["id"] for r in rows]


def approved_files(db: Client, course_id: str, ids: list[int]) -> dict[int, dict]:
    if not ids:
        return {}
    arts = (
        db.table("artifacts")
        .select("id,file_name,storage_url")
        .eq("course_id", course_id)
        .eq("status", "approved")
        .in_("id", ids)
        .execute()
        .data
        or []
    )
    return {int(a["id"]): a for a in arts}


def _build_context_and_sources(
    db: Client, course_id: str, chunks: list[dict[str, Any]], max_chars: int
) -> tuple[str, list[dict[str, Any]]]:
    """Only cite approved files whose text actually made it into the budget."""
    files = approved_files(db, course_id, list(dict.fromkeys(c["artifact_id"] for c in chunks)))
    sources = {}
    parts = []
    remaining = max_chars
    for chunk in chunks:
        aid = chunk["artifact_id"]
        file = files.get(aid)
        if not file or not chunk["content"].strip():
            continue
        if parts:
            remaining -= 2
        if remaining <= 0:
            break
        content = chunk["content"][:remaining]
        parts.append(content)
        remaining -= len(content)
        sources.setdefault(
            aid,
            {
                "artifact_id": aid,
                "file_name": file["file_name"],
                "storage_url": file.get("storage_url") or "",
            },
        )
    return "\n\n".join(parts), list(sources.values())


def get_course_chunks(
    supabase: Client,
    course_id: str,
    artifact_ids: list[int] | None = None,
    max_chars: int = 80_000,
) -> tuple[str, list[dict[str, Any]]]:
    """Return (context_text, sources) for generation — all chunks, ordered."""
    if artifact_ids == [] or max_chars <= 0:
        return "", []
    q = (
        supabase.table("artifact_chunks")
        .select("id, artifact_id, chunk_index, content")
        .eq("course_id", course_id)
        .order("artifact_id")
        .order("chunk_index")
    )
    if artifact_ids:
        q = q.in_("artifact_id", artifact_ids)
    chunks = q.execute().data or []
    return _build_context_and_sources(supabase, course_id, chunks, max_chars)


def get_course_chunks_sampled(
    supabase: Client,
    course_id: str,
    artifact_ids: list[int] | None = None,
    sample_n: int = 12,
    fetch_limit: int = 200,
    max_chars: int = 60_000,
) -> tuple[str, list[dict[str, Any]]]:
    """带随机采样的上下文构建，专为防重复生成设计。

    每次随机打乱 fetch_limit 个 chunks，取前 sample_n 个，
    确保 LLM 每次看到不同的知识面切片，避免重复题目。
    """
    if artifact_ids == [] or max_chars <= 0:
        return "", []
    q = (
        supabase.table("artifact_chunks")
        .select("id, artifact_id, chunk_index, content")
        .eq("course_id", course_id)
        .limit(fetch_limit)
    )
    if artifact_ids:
        q = q.in_("artifact_id", artifact_ids)
    chunks = q.execute().data or []
    if not chunks:
        return "", []
    random.shuffle(chunks)
    return _build_context_and_sources(supabase, course_id, chunks[:sample_n], max_chars)
