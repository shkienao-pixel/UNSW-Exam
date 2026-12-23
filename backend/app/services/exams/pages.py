"""Store private exam figures. Do not remove a crop still used by a mock paper."""

from __future__ import annotations

import logging
import re

from supabase import Client

from app.services import image_storage

logger = logging.getLogger(__name__)


def purge_artifact_page_images(supabase: Client, artifact_id: int) -> None:
    """Best effort cleanup of generated files only, including legacy public crops."""
    locations = [
        (image_storage.BUCKET, f"questions/{artifact_id}", image_storage.FILE),
        ("exam-pages", str(artifact_id), re.compile(r"p[0-9]+_q[0-9]+\.jpg")),
    ]
    for bucket, folder, pattern in locations:
        try:
            store = supabase.storage.from_(bucket)
            items = store.list(path=folder) or []
            files = [obj["name"] for obj in items if pattern.fullmatch(obj.get("name") or "")]
            if not files:
                continue
            # Query the current references after the original source rows were removed.
            active = (
                supabase.table("exam_questions")
                .select("page_image_url")
                .like("page_image_url", f"%/{bucket}/{folder}/%")
                .limit(1000)
                .execute()
                .data
                or []
            )
            if len(active) >= 1000:
                continue
            keep = {r["page_image_url"].split("?", 1)[0].rsplit("/", 1)[-1] for r in active}
            paths = [f"{folder}/{name}" for name in files if name not in keep]
            if paths:
                store.remove(paths)
        except Exception as exc:
            logger.warning(
                "Crop cleanup skipped for artifact %s (%s)", artifact_id, type(exc).__name__
            )


def _upload_page_image(
    supabase: Client, jpeg_bytes: bytes, artifact_id: int, page_num: int, q_index: int = 0
) -> str | None:
    """Return a durable reference. Only the authorised paper read path signs it."""
    try:
        path = image_storage.store(
            supabase, "questions", str(artifact_id), jpeg_bytes, "image/jpeg"
        )
        return image_storage.base_url() + path
    except Exception as exc:
        logger.warning(
            "Crop upload failed for artifact %s page %d q %d (%s)",
            artifact_id,
            page_num + 1,
            q_index,
            type(exc).__name__,
        )
        return None
