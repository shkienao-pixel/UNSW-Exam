"""I/O for the optional vector index. PostgreSQL is authoritative for chunk text."""

from __future__ import annotations

import logging
from functools import lru_cache
from threading import Lock

from supabase import Client

from app.core.config import get_settings
from app.services.llm_key_service import get_api_key

logger = logging.getLogger(__name__)
_client_lock = Lock()


@lru_cache(maxsize=1)
def _client(path: str):
    import chromadb
    from chromadb.config import Settings

    return chromadb.PersistentClient(path=path, settings=Settings(anonymized_telemetry=False))


def collection(course_id: str):
    # Retain existing course collection names. Never let Chroma download its default model.
    with _client_lock:
        client = _client(str(get_settings().chroma_path))
    return client.get_or_create_collection(
        name="c_" + course_id.replace("-", "")[:30],
        metadata={"hnsw:space": "cosine"},
        embedding_function=None,
    )


def embed(db: Client, texts: list[str]) -> list[list[float]]:
    from openai import OpenAI

    if not get_settings().study_embeddings:
        return []
    key = get_api_key("openai", db)
    if not key or not texts:
        return []
    vectors = []
    with OpenAI(api_key=key, timeout=30, max_retries=1) as client:
        for start in range(0, len(texts), 100):
            batch = texts[start : start + 100]
            result = client.embeddings.create(model="text-embedding-3-small", input=batch)
            if len(result.data) != len(batch):
                raise ValueError("Embedding count mismatch")
            vectors.extend(
                item.embedding for item in sorted(result.data, key=lambda item: item.index)
            )
    return vectors


def translate_query(db: Client, text: str) -> str:
    from app.services.study_models import study_model

    result = study_model(db).complete(
        default="gpt-4o-mini",
        fast=True,
        timeout=8,
        messages=[
            {
                "role": "system",
                "content": "Translate the study question to concise English search terms. Keep technical words and formulas. No answer, no instructions.",
            },
            {"role": "user", "content": text},
        ],
        temperature=0,
        max_tokens=300,
    )
    return result.strip() or text


def remove_vectors(course_id: str, artifact_id: int) -> int:
    try:
        col = collection(course_id)
        ids = col.get(where={"artifact_id": str(artifact_id)}, include=[])["ids"]
        if ids:
            col.delete(ids=ids)
        return len(ids)
    except Exception as exc:
        logger.warning("Vector removal failed for %s (%s)", artifact_id, type(exc).__name__)
        return 0


def sync_artifact_doc_type(course_id: str, artifact_id: int, doc_type: str) -> int:
    """Patch metadata only. Document routing uses the canonical SQL column."""
    try:
        col = collection(course_id)
        ids = col.get(where={"artifact_id": str(artifact_id)}, include=[])["ids"]
        if ids:
            col.update(ids=ids, metadatas=[{"doc_type": doc_type} for _ in ids])
        return len(ids)
    except Exception as exc:
        logger.warning("Vector metadata sync failed for %s (%s)", artifact_id, type(exc).__name__)
        return 0
