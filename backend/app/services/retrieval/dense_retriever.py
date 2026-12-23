"""Scoped vector lookup and verification against the active SQL index."""

from __future__ import annotations

import logging
from dataclasses import dataclass

from supabase import Client

from . import vectors

logger = logging.getLogger(__name__)


@dataclass
class ChunkHit:
    chunk_id: str
    content: str
    artifact_id: int
    chunk_index: int
    score: float


def _live_hits(db: Client, course_id: str, ranked: dict[str, tuple[int, float]]) -> list[ChunkHit]:
    """Deleted, superseded and cross-course vector IDs cannot supply answer text."""
    if not ranked:
        return []
    rows = (
        db.table("artifact_chunks")
        .select("id,artifact_id,chunk_index,content")
        .eq("course_id", course_id)
        .in_("id", list(ranked))
        .execute()
        .data
        or []
    )
    hits = []
    for row in rows:
        cid = str(row["id"])
        pair = ranked.get(cid)
        if pair and int(row["artifact_id"]) == pair[0]:
            hits.append(ChunkHit(cid, row["content"], pair[0], row["chunk_index"], pair[1]))
    return sorted(hits, key=lambda h: (-h.score, h.chunk_id))


def dense_retrieve(
    db: Client,
    course_id: str,
    queries: list[str],
    top_k: int = 20,
    artifact_ids: list[int] | None = None,
) -> list[ChunkHit]:
    """Filter before ranking, then keep each passage's best bilingual score."""
    from app.core.config import get_settings

    if artifact_ids == [] or not queries or top_k <= 0 or not get_settings().study_embeddings:
        return []
    allowed = set(artifact_ids) if artifact_ids is not None else None
    try:
        col = vectors.collection(course_id)
        size = col.count()
        if not size:
            return []
        embeddings = vectors.embed(db, queries)
        if not embeddings:
            return []
        where = {"artifact_id": {"$in": [str(a) for a in sorted(allowed)]}} if allowed else None
        result = col.query(
            query_embeddings=embeddings,
            n_results=min(top_k, size),
            where=where,
            include=["metadatas", "distances"],
        )
        ranked: dict[str, tuple[int, float]] = {}
        for ids, metas, distances in zip(
            result["ids"], result["metadatas"], result["distances"], strict=True
        ):
            for cid, meta, distance in zip(ids, metas, distances, strict=True):
                aid = int(meta["artifact_id"])
                if allowed is not None and aid not in allowed:
                    continue
                score = 1.0 - min(float(distance), 1.0)
                if cid not in ranked or ranked[cid][1] < score:
                    ranked[cid] = (aid, score)
        return _live_hits(db, course_id, ranked)[:top_k]
    except Exception as exc:
        logger.warning("Dense retrieval unavailable for %s (%s)", course_id, type(exc).__name__)
        return []
