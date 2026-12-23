"""Artifact storage service — Supabase Storage backend.

Supports: PDF, Word (.docx), Python (.py), URL references.
Admin uploads → status='approved' immediately.
User uploads  → status='pending', requires admin review.
"""

from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import BinaryIO, Literal
from urllib.parse import urlsplit

from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.services.course_files import delete_artifact, save_artifact
from app.services.file_links import freshen_artifact_urls, permitted_ids

_UNSAFE_CHARS = re.compile(r"[^a-zA-Z0-9.\-]")


FileType = Literal["pdf", "word", "python", "text", "notebook", "url", "other"]

_EXT_TO_TYPE: dict[str, FileType] = {
    ".pdf": "pdf",
    ".docx": "word",
    ".doc": "word",
    ".py": "python",
    ".txt": "text",
    ".ipynb": "notebook",
}

# Magic bytes for file types that could be abused if faked by extension
_MAGIC_BYTES: dict[str, bytes] = {
    "pdf": b"%PDF",
    "word": b"PK\x03\x04",  # DOCX/XLSX/PPTX are ZIP archives
}

_TYPE_TO_MIME: dict[str, str] = {
    "pdf": "application/pdf",
    "word": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "python": "text/x-python",
    "text": "text/plain",
    "notebook": "application/x-ipynb+json",
    "other": "application/octet-stream",
}


MAX_UPLOAD_BYTES = 50 * 1024 * 1024


def read_upload(source: BinaryIO) -> bytes:
    data = source.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise AppError("File too large. Maximum upload size is 50 MB.", 413)
    if not data:
        raise AppError("Uploaded file is empty")
    return data


def _display_name(name: str) -> str:
    # Keep the human-readable Unicode name separate from the storage key.
    base = Path(name.replace(chr(92), "/")).name
    return "".join(c for c in base if c.isprintable()).strip() or "upload.bin"


def _detect_file_type(filename: str) -> FileType:
    ext = Path(filename).suffix.lower()
    return _EXT_TO_TYPE.get(ext, "other")


def _check_magic_bytes(file_type: str, data: bytes) -> bool:
    """Return False if file content doesn't match expected magic bytes."""
    magic = _MAGIC_BYTES.get(file_type)
    if magic is None:
        return True
    return data[: len(magic)] == magic


def _sanitize_filename(name: str) -> str:
    stem = Path(name).stem
    suffix = Path(name).suffix or ".bin"
    clean = _UNSAFE_CHARS.sub("_", stem)[:80]
    return f"{clean}{suffix}"


def _file_hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def store_file(
    supabase: Client,
    user_id: str | None,
    course_id: str,
    file_name: str,
    file_bytes: bytes,
    status: str = "pending",
    uploaded_by: str | None = None,
    doc_type: str = "lecture",
) -> dict:
    """Upload a file to Supabase Storage and record metadata.

    status='approved'  → admin upload, immediately usable
    status='pending'   → user upload, needs admin review
    """
    if not file_bytes:
        raise AppError("Uploaded file is empty")

    cfg = get_settings()
    display_name = _display_name(file_name)
    safe_name = _sanitize_filename(display_name)
    file_hash = _file_hash(file_bytes)
    file_type = _detect_file_type(safe_name)

    legacy_doc = Path(display_name).suffix.lower() == ".doc" and file_bytes.startswith(
        bytes.fromhex("D0CF11E0A1B11AE1")
    )
    if not legacy_doc and not _check_magic_bytes(file_type, file_bytes):
        raise AppError(
            f"File content does not match its extension ({Path(safe_name).suffix}). "
            "Please upload a valid file."
        )

    owner = user_id or "admin"
    storage_path = f"{course_id}/{owner}/{file_hash[:16]}_{safe_name}"
    content_type = (
        "application/msword"
        if legacy_doc
        else _TYPE_TO_MIME.get(file_type, "application/octet-stream")
    )

    # Upload to Supabase Storage (upsert = overwrite if same path)
    try:
        supabase.storage.from_(cfg.supabase_storage_bucket).upload(
            path=storage_path,
            file=file_bytes,
            file_options={"content-type": content_type, "upsert": "true"},
        )
    except Exception as exc:
        msg = str(exc)
        # Supabase 返回 "already exists" 或 "Duplicate" 时视为幂等成功
        if "already exists" in msg.lower() or "duplicate" in msg.lower():
            pass  # 已存在，upsert 逻辑视为成功
        else:
            raise AppError("Storage upload failed.", 502) from None

    # Keep only the storage path. A new link belongs to the current caller.
    row = save_artifact(
        supabase=supabase,
        user_id=user_id,
        course_id=course_id,
        file_name=display_name,
        file_hash=file_hash,
        file_type=file_type,
        doc_type=doc_type,
        status=status,
        storage_path=storage_path,
        uploaded_by=uploaded_by,
    )
    return freshen_artifact_urls(supabase, [row])[0]


def store_url(
    supabase: Client,
    user_id: str,
    course_id: str,
    url: str,
    display_name: str = "",
    status: str = "pending",
    doc_type: str = "other",
) -> dict:
    """Record a URL reference (no file upload, just metadata)."""
    url = url.strip()
    try:
        address = urlsplit(url)
        if (
            address.scheme not in {"http", "https"}
            or not address.hostname
            or address.username
            or address.password
        ):
            raise ValueError
    except ValueError as exc:
        raise AppError("Provide a valid HTTP or HTTPS link", 422) from exc
    url_hash = hashlib.sha256(url.encode()).hexdigest()
    name = display_name or url[:80]

    return save_artifact(
        supabase=supabase,
        user_id=user_id,
        course_id=course_id,
        file_name=name,
        file_hash=url_hash,
        file_type="url",
        doc_type=doc_type,
        status=status,
        storage_path=None,
        storage_url=url,
        file_path=url,
        uploaded_by=user_id,
    )


def remove_artifact(
    supabase: Client,
    user_id: str | None,
    course_id: str,
    artifact_id: int,
    storage_path: str | None = None,
) -> None:
    """Only remove storage bytes after the owner-scoped deletion succeeded."""
    delete_artifact(supabase, user_id, course_id, artifact_id)
    cfg = get_settings()
    if storage_path:
        try:
            supabase.storage.from_(cfg.supabase_storage_bucket).remove([storage_path])
        except Exception:
            pass  # best-effort


def get_all_accessible_artifact_ids(
    supabase: Client,
    user_id: str,
    course_id: str,
) -> list[int]:
    rows = (
        supabase.table("artifacts")
        .select("id,user_id")
        .eq("course_id", course_id)
        .eq("status", "approved")
        .execute()
        .data
        or []
    )
    permitted = permitted_ids(supabase, user_id, rows)
    return [row["id"] for row in rows if row["id"] in permitted]


def filter_accessible_artifact_ids(
    supabase: Client, user_id: str, artifact_ids: list[int], *, course_id: str | None = None
) -> list[int]:
    """A selected source must still be approved, even when previously unlocked."""
    if not artifact_ids:
        return []
    query = (
        supabase.table("artifacts")
        .select("id,user_id")
        .eq("status", "approved")
        .in_("id", artifact_ids)
    )
    if course_id is not None:
        query = query.eq("course_id", course_id)
    rows = query.execute().data or []
    permitted = permitted_ids(supabase, user_id, rows)
    return [aid for aid in dict.fromkeys(artifact_ids) if aid in permitted]


def download_artifact_bytes(supabase: Client, storage_path: str) -> bytes:
    """Download raw bytes from Supabase Storage."""
    cfg = get_settings()
    try:
        data = supabase.storage.from_(cfg.supabase_storage_bucket).download(storage_path)
        return data
    except Exception as exc:
        raise AppError("Could not download this file.", 502) from exc
