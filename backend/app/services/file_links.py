"""Reissue private object URLs only for authorised readers. Public URL references are unchanged."""

from __future__ import annotations

import logging
from typing import Any
from urllib.parse import urlsplit

from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import AppError, NotFoundError
from app.services.storage_links import LIFETIME, sign_paths

logger = logging.getLogger(__name__)


def permitted_ids(db: Client, user_id: str, rows: list[dict]) -> set[int]:
    owned = {r["id"] for r in rows if r.get("user_id") == user_id}
    others = {r["id"] for r in rows if r.get("status", "approved") == "approved"} - owned
    if not others:
        return owned
    try:
        unlocked = (
            db.table("user_unlocked_files")
            .select("artifact_id")
            .eq("user_id", user_id)
            .in_("artifact_id", sorted(others))
            .execute()
            .data
            or []
        )
    except Exception:
        # Fail closed on a transient entitlements lookup error.
        logger.warning("Could not read file entitlements")
        return owned
    return owned | (others & {row["artifact_id"] for row in unlocked})


def signed(value: str | None) -> bool:
    if not value:
        return False
    try:
        return "/storage/v1/object/sign/" in urlsplit(value).path
    except ValueError:
        return False


def freshen_artifact_urls(db: Client, rows: list[dict]) -> list[dict]:
    """Only pass rows already filtered by ownership, entitlements, or administrator access."""
    paths = list(
        dict.fromkeys(
            r["storage_path"] for r in rows if r.get("storage_path") and not r.get("is_locked")
        )
    )
    links = sign_paths(db, get_settings().supabase_storage_bucket, paths)
    updated = []
    for row in rows:
        if row.get("is_locked"):
            updated.append({**row, "storage_path": None, "storage_url": None, "file_path": None})
        elif path := row.get("storage_path"):
            updated.append({**row, "storage_url": links.get(path)})
        else:
            updated.append(row)
    return updated


def approved_links(db: Client, course_id: str, permitted: list[int]) -> dict[int, str]:
    if not permitted:
        return {}
    rows = (
        db.table("artifacts")
        .select("id,storage_url,storage_path")
        .eq("course_id", course_id)
        .eq("status", "approved")
        .in_("id", permitted)
        .execute()
        .data
        or []
    )
    return {r["id"]: r.get("storage_url") or "" for r in freshen_artifact_urls(db, rows)}


def answer_sources(
    db: Client, course_id: str, allowed: list[int], sources: list[dict]
) -> list[dict]:
    """Retrieval contains metadata, never a reusable grant to download a stored file."""
    permitted = set(allowed)
    ids = list(
        dict.fromkeys(
            s["artifact_id"]
            for s in sources
            if s.get("artifact_id") in permitted
            and (not s.get("storage_url") or signed(s["storage_url"]))
        )
    )
    links = {}
    if ids:
        try:
            links = approved_links(db, course_id, ids)
        except Exception as exc:
            logger.warning("Could not attach material links (%s)", type(exc).__name__)
    result = []
    for source in sources:
        aid = source.get("artifact_id")
        if aid not in permitted:
            continue
        url = links.get(aid, "") if aid in ids else source.get("storage_url") or ""
        result.append({**source, "storage_url": url})
    return result


def read_link(db: Client, user_id: str, course_id: str, artifact_id: int) -> dict[str, Any]:
    """Refresh without charging. Access may have changed since an older answer was saved."""
    rows = (
        db.table("artifacts")
        .select("id,storage_path,user_id,status,file_name")
        .eq("course_id", course_id)
        .eq("id", artifact_id)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows or not rows[0].get("storage_path"):
        raise NotFoundError("Artifact")
    row = rows[0]
    if artifact_id not in permitted_ids(db, user_id, [row]):
        raise NotFoundError("Artifact")
    target = freshen_artifact_urls(db, [row])[0].get("storage_url")
    if not target:
        raise AppError("Storage link unavailable", 503)
    return {"storage_url": target, "expires_in": LIFETIME, "file_name": row["file_name"]}
