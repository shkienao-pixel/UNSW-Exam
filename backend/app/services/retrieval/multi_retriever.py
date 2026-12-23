from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from supabase import Client

from .catalog import approved_files
from .chunking import is_chinese
from .dense_retriever import ChunkHit, dense_retrieve
from .fusion import rrf_fuse
from .sparse_retriever import sparse_retrieve
from .vectors import translate_query

logger = logging.getLogger(__name__)


@dataclass
class RetrievalConfig:
    dense_top_k: int = 20
    sparse_top_k: int = 20
    final_top_k: int = 10
    query: str = ""
    bilingual: bool = True
    dense_only: bool = False


FLASHCARD_CONFIG = RetrievalConfig(
    dense_top_k=25,
    sparse_top_k=25,
    final_top_k=12,
    query="key concepts definitions algorithms important terms",
)
QUIZ_CONFIG = RetrievalConfig(
    dense_top_k=30,
    sparse_top_k=30,
    final_top_k=15,
    query="exam questions practice problems solutions worked examples",
)


def multi_retrieve(
    supabase: Client,
    course_id: str,
    config: RetrievalConfig,
    artifact_ids: list[int] | None = None,
) -> list[dict[str, Any]]:
    """Run dense+sparse retrieval, fuse with RRF, enrich with artifact metadata."""
    if artifact_ids == [] or config.final_top_k <= 0:
        return []
    # When embeddings are not enabled, generic search terms such as "exam" turn up
    # mainly sample exam slides. Use the actual selected lecture, not just its samples.
    from app.core.config import get_settings

    if (
        config in (QUIZ_CONFIG, FLASHCARD_CONFIG)
        and artifact_ids
        and len(artifact_ids) == 1
        and not get_settings().study_embeddings
    ):
        hits = _db_fallback(supabase, course_id, 240, artifact_ids)
        if hits:
            remaining = 55_000
            chosen = []
            for hit in hits:
                if len(hit.content) > remaining and chosen:
                    break
                chosen.append(hit)
                remaining -= len(hit.content)
            return _enrich(supabase, course_id, chosen)
    query = config.query or "course concepts key points"
    queries = _bilingual_queries(supabase, query) if config.bilingual else [query]

    dense_hits = dense_retrieve(supabase, course_id, queries, config.dense_top_k, artifact_ids)

    sparse_hits: list[ChunkHit] = []
    if not config.dense_only:
        sparse_hits = sparse_retrieve(
            supabase, course_id, " ".join(reversed(queries)), config.sparse_top_k, artifact_ids
        )

    if dense_hits and sparse_hits:
        fused = rrf_fuse([dense_hits, sparse_hits], top_k=config.final_top_k)
    elif dense_hits:
        fused = dense_hits[: config.final_top_k]
    elif sparse_hits:
        fused = sparse_hits[: config.final_top_k]
    else:
        fused = _db_fallback(supabase, course_id, config.final_top_k, artifact_ids)

    return _enrich(supabase, course_id, fused)


def _bilingual_queries(db: Client, query: str) -> list[str]:
    if is_chinese(query):
        try:
            en = translate_query(db, query)
            if en and en.strip().casefold() != query.strip().casefold():
                return [query, en]
        except Exception as exc:
            logger.info("Using original query only (%s)", type(exc).__name__)
    return [query]


def _db_fallback(
    supabase: Client,
    course_id: str,
    top_k: int,
    artifact_ids: list[int] | None,
) -> list[ChunkHit]:
    if artifact_ids == [] or top_k <= 0:
        return []
    q = (
        supabase.table("artifact_chunks")
        .select("id, artifact_id, chunk_index, content")
        .eq("course_id", course_id)
        .order("artifact_id")
        .order("chunk_index")
        .limit(top_k)
    )
    if artifact_ids:
        q = q.in_("artifact_id", artifact_ids)
    return [
        ChunkHit(
            chunk_id=str(r["id"]),
            content=r["content"],
            artifact_id=r["artifact_id"],
            chunk_index=r["chunk_index"],
            score=0.1,
        )
        for r in (q.execute().data or [])[:top_k]
    ]


def _enrich(supabase: Client, course_id: str, hits: list[ChunkHit]) -> list[dict[str, Any]]:
    art_map = approved_files(supabase, course_id, list({h.artifact_id for h in hits}))
    return [
        {
            "chunk_id": h.chunk_id,
            "content": h.content,
            "artifact_id": h.artifact_id,
            "chunk_index": h.chunk_index,
            "score": h.score,
            "file_name": art_map[h.artifact_id]["file_name"],
            "storage_url": art_map[h.artifact_id].get("storage_url") or "",
        }
        for h in hits
        if h.artifact_id in art_map
    ]


def search_chunks(
    supabase: Client,
    course_id: str,
    query: str,
    top_k: int = 6,
    artifact_ids: list[int] | None = None,
) -> list[dict[str, Any]]:
    """Search the active course index with bilingual question expansion."""
    return multi_retrieve(
        supabase,
        course_id,
        RetrievalConfig(
            dense_top_k=max(top_k * 3, 15),
            sparse_top_k=max(top_k * 3, 15),
            final_top_k=top_k,
            query=query,
            bilingual=is_chinese(query),
        ),
        artifact_ids,
    )
