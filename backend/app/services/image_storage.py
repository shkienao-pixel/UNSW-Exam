"""Validate raster attachments before uploading to the configured storage bucket."""

from __future__ import annotations

import logging
import re
import threading
from uuid import uuid4

from storage3.exceptions import StorageApiError
from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.services.storage_links import sign_paths

MAX_BYTES = 10 * 1024 * 1024
IMAGE_EXTENSIONS = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
}
logger = logging.getLogger(__name__)
_lock = threading.Lock()
BUCKET = "exam-study-images"
FILE = re.compile(r"[a-f0-9]{32}\.(?:jpg|png|webp|gif)")
PERSONAL = {"notes", "answers", "diagrams"}


def matches_image(data: bytes, mime: str, *, allow_heic: bool = False) -> bool:
    match mime:
        case "image/png":
            return data.startswith(b"\x89PNG\r\n\x1a\n")
        case "image/jpeg":
            return data.startswith(b"\xff\xd8\xff")
        case "image/webp":
            return data.startswith(b"RIFF") and data[8:12] == b"WEBP"
        case "image/gif":
            return data.startswith((b"GIF87a", b"GIF89a"))
        case "image/heic" | "image/heif":
            return (
                allow_heic
                and data[4:8] == b"ftyp"
                and data[8:12] in {b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1"}
            )
        case _:
            return False


def ensure_private(db: Client) -> None:
    """Only create our own bucket. Never change the visibility of existing user data."""
    with _lock:
        try:
            try:
                bucket = db.storage.get_bucket(BUCKET)
            except StorageApiError as err:
                if str(err.status) != "404" and err.code not in ("NoSuchBucket", "BucketNotFound"):
                    raise
                try:
                    db.storage.create_bucket(
                        BUCKET,
                        options={
                            "public": False,
                            "file_size_limit": MAX_BYTES,
                            "allowed_mime_types": list(IMAGE_EXTENSIONS),
                        },
                    )
                except StorageApiError as race:
                    if str(race.status) not in ("409", "400"):
                        raise
                bucket = db.storage.get_bucket(BUCKET)
            if bucket.public is not False:
                raise ValueError("private bucket required")
        except Exception as exc:
            logger.warning("Private media storage unavailable (%s)", type(exc).__name__)
            raise AppError("无法确认图片存储权限，未上传图片。", 503) from exc


def base_url() -> str:
    return get_settings().supabase_url.rstrip("/") + "/storage/v1/object/sign/" + BUCKET + "/"


def object_path(value: str | None, kind: str, owner: str | None = None) -> str | None:
    """Only resolve generated keys in the expected namespace and project."""
    if not isinstance(value, str) or not value.startswith(base_url()):
        return None
    tail = value[len(base_url()) :].split("?", 1)[0].split("#", 1)[0]
    parts = tail.split("/")
    if len(parts) != 3 or parts[0] != kind or not FILE.fullmatch(parts[2]):
        return None
    if kind == "questions":
        return tail if re.fullmatch(r"[1-9][0-9]*", parts[1]) else None
    if kind in PERSONAL and parts[1] == owner and re.fullmatch(r"[a-zA-Z0-9_-]+", parts[1]):
        return tail
    return None


def links(db: Client, keys: list[str]) -> dict[str, str]:
    return sign_paths(db, BUCKET, list(dict.fromkeys(keys)))


def link(db: Client, key: str) -> str:
    url = links(db, [key]).get(key)
    if not url:
        raise AppError("暂时无法打开图片，请稍后重试。", 503)
    return url


def personal_link(db: Client, user: str, kind: str, name: str) -> str:
    if (
        kind not in PERSONAL
        or not FILE.fullmatch(name)
        or not re.fullmatch(r"[a-zA-Z0-9_-]+", user)
    ):
        raise AppError("找不到图片。", 404)
    return link(db, f"{kind}/{user}/{name}")


def store(db: Client, kind: str, owner: str, data: bytes, mime: str) -> str:
    if len(data) > MAX_BYTES:
        raise AppError("图片不能超过 10 MB。", 413)
    if not matches_image(data, mime):
        raise AppError("图片格式或内容无效。", 422)
    path = f"{kind}/{owner}/{uuid4().hex}.{IMAGE_EXTENSIONS[mime]}"
    if object_path(base_url() + path, kind, owner) != path:
        raise AppError("无效的图片位置。", 422)
    ensure_private(db)
    try:
        db.storage.from_(BUCKET).upload(path, data, {"content-type": mime, "upsert": "false"})
    except Exception as exc:
        raise AppError("图片上传失败，请稍后重试。", 503) from exc
    return path


def upload_image(db: Client, kind: str, owner: str, data: bytes, mime: str) -> str:
    path = store(db, kind, owner, data, mime)
    try:
        return link(db, path)
    except AppError:
        # A failed first response has no persisted reference yet.
        try:
            db.storage.from_(BUCKET).remove([path])
        except Exception as exc:
            logger.warning("Orphaned image cleanup failed (%s)", type(exc).__name__)
        raise
