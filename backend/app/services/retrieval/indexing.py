"""Replace one approved document's searchable text and refresh the local vector cache."""

from __future__ import annotations

import logging
from threading import Lock

from supabase import Client

from app.services.artifact_service import download_artifact_bytes
from app.services.text_extractor import extract_text

from . import vectors
from .chunking import chunk_pages, clean_text

logger = logging.getLogger(__name__)
# Serialize local cache changes for the same document without unbounded per-file locks.
_locks = [Lock() for _ in range(64)]


def _refresh_cache(
    db: Client,
    course_id: str,
    artifact_id: int,
    file_name: str,
    ids: list[str],
    chunks: list[tuple[str, int]],
) -> None:
    from app.core.config import get_settings

    if not get_settings().study_embeddings:
        return  # Previous embedding IDs are ignored by SQL material selection.
    vectors.remove_vectors(course_id, artifact_id)
    try:
        texts = [text for text, _ in chunks]
        embeddings = vectors.embed(db, texts)
        if not embeddings:
            return
        col = vectors.collection(course_id)
        for offset in range(0, len(ids), 256):
            group = slice(offset, offset + 256)
            # Text is read from SQL at query time, so no second stored copy is needed.
            col.upsert(
                ids=ids[group],
                embeddings=embeddings[group],
                metadatas=[
                    {
                        "artifact_id": str(artifact_id),
                        "course_id": course_id,
                        "file_name": file_name,
                        "chunk_index": offset + i,
                        "page_num": page,
                    }
                    for i, (_, page) in enumerate(chunks[group])
                ],
            )
    except Exception as exc:
        logger.warning("Using SQL index only for %s (%s)", artifact_id, type(exc).__name__)


def process_artifact(
    supabase: Client,
    artifact_id: int,
    course_id: str,
    file_name: str,
    file_type: str,
    storage_path: str,
) -> int:
    """An empty extraction or a failed transaction leaves the last good index intact."""
    data = download_artifact_bytes(supabase, storage_path)
    text = clean_text(extract_text(file_type, data, page_markers=True))
    if len(text) < 100 or not (chunks := chunk_pages(text)):
        return 0
    with _locks[artifact_id % len(_locks)]:
        result = (
            supabase.rpc(
                "replace_material_chunks",
                {
                    "p_artifact_id": artifact_id,
                    "p_course_id": course_id,
                    "p_passages": [part for part, _ in chunks],
                },
            )
            .execute()
            .data
        )
        if not isinstance(result, list) or len(result) != len(chunks):
            raise ValueError("Invalid document index receipt")
        _refresh_cache(
            supabase, course_id, artifact_id, file_name, [str(i) for i in result], chunks
        )
    return len(chunks)


def reindex_course(supabase: Client, course_id: str) -> dict[str, int]:
    files = (
        supabase.table("artifacts")
        .select("id,file_name,file_type,storage_path")
        .eq("course_id", course_id)
        .eq("status", "approved")
        .execute()
        .data
        or []
    )
    processed = errors = total_chunks = 0
    for file in files:
        path = file.get("storage_path")
        kind = file.get("file_type", "pdf")
        if not path or kind in ("url", "python", "notebook"):
            continue
        try:
            count = process_artifact(supabase, file["id"], course_id, file["file_name"], kind, path)
            total_chunks += count
            processed += 1
        except Exception as exc:
            errors += 1
            logger.warning("Reindex failed for %s (%s)", file["id"], type(exc).__name__)
    return {"processed": processed, "chunks": total_chunks, "errors": errors}


def purge_artifact_chunks(supabase: Client, course_id: str, artifact_id: int) -> int:
    """Run on rejection. Queries also check current approval when cleanup is delayed."""
    with _locks[artifact_id % len(_locks)]:
        try:
            supabase.table("artifact_chunks").delete().eq("course_id", course_id).eq(
                "artifact_id", artifact_id
            ).execute()
        except Exception as exc:
            logger.warning("SQL purge failed for %s (%s)", artifact_id, type(exc).__name__)
        return vectors.remove_vectors(course_id, artifact_id)
