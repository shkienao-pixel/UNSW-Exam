"""Accept the existing base64 upload contract and owner-scoped [IMG:url] answers."""

import base64
import re
from urllib.parse import urlsplit

from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import AppError, NotFoundError
from app.services import image_storage
from app.services.image_storage import MAX_BYTES, upload_image

BUCKET = "answer-images"


def upload_answer(db: Client, user_id: str, encoded: str, mime: str) -> str:
    if len(encoded) > 4 * ((MAX_BYTES + 2) // 3):
        raise AppError("图片不能超过 10 MB。", 413)
    try:
        data = base64.b64decode(encoded, validate=True)
    except ValueError as exc:
        raise AppError("图片数据无效。", 422) from exc
    return upload_image(db, "answers", user_id, data, "image/jpeg" if mime == "image/jpg" else mime)


def verify_image_owner(url: str, user_id: str) -> str | None:
    # Only forward answer attachments uploaded by the current account to vision grading.
    if key := image_storage.object_path(url, "answers", user_id):
        return key
    # Public URLs from the previous application remain usable by their owner.
    storage = urlsplit(get_settings().supabase_url)
    try:
        image = urlsplit(url)
    except ValueError as exc:
        raise AppError("请重新上传自己的答题图片。", 422) from exc
    directory = storage.path.rstrip("/") + f"/storage/v1/object/public/{BUCKET}/{user_id}/"
    if (
        image.scheme != storage.scheme
        or image.netloc != storage.netloc
        or not image.path.startswith(directory)
        or not re.fullmatch(
            r"[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|gif|webp)", image.path[len(directory) :]
        )
    ):
        raise AppError("请重新上传自己的答题图片。", 422)
    return None


def stable_answer(text: str, user: str) -> str:
    """Keep submission identity stable if another reader renewed a token."""
    match = re.match(r"^\s*\[IMG:(https?://[^\]]+)\]", text)
    if not match:
        return text
    url = match.group(1)
    key = verify_image_owner(url, user)
    return (
        text[: match.start(1)] + image_storage.base_url() + key + text[match.end(1) :]
        if key
        else text
    )


def display_images(db: Client, rows: list[dict], user: str | None = None) -> list[dict]:
    """Call only after the paper, mistake, favorite or admin query has checked access."""
    references = []
    copies = [dict(row) for row in rows]
    for row in copies:
        url = row.get("page_image_url")
        if key := image_storage.object_path(url, "questions"):
            references.append((row, "page_image_url", key, url))
        if not user:
            continue
        for field in ("prev_answer", "user_answer"):
            text = row.get(field)
            m = re.match(r"^\s*\[IMG:(https?://[^\]]+)\]", text) if isinstance(text, str) else None
            if not m:
                continue
            if key := image_storage.object_path(m.group(1), "answers", user):
                references.append((row, field, key, m.group(1)))
            elif m.group(1).startswith(image_storage.base_url()):
                row[field] = text[m.end() :].lstrip()
    issued = image_storage.links(db, [key for _, _, key, _ in references])
    for row, field, key, url in references:
        row[field] = row[field].replace(url, issued.get(key, image_storage.base_url() + key), 1)
    return copies


def question_link(
    db: Client, user_id: str, question_id: int | None, scope: str, filename: str
) -> str:
    """The requested key must belong to this exact question, never to a user attachment."""
    path = f"questions/{scope}/{filename}"
    if not question_id or not image_storage.object_path(
        image_storage.base_url() + path, "questions"
    ):
        raise NotFoundError("Image")
    rows = (
        db.table("exam_questions")
        .select("artifact_id,source_type,mock_session_id,page_image_url")
        .eq("id", question_id)
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows or image_storage.object_path(rows[0].get("page_image_url"), "questions") != path:
        raise NotFoundError("Image")
    row = rows[0]
    if row["source_type"] == "past_exam":
        if str(row["artifact_id"]) != scope or not (
            db.table("exam_unlocks")
            .select("artifact_id")
            .eq("user_id", user_id)
            .eq("artifact_id", row["artifact_id"])
            .limit(1)
            .execute()
            .data
        ):
            raise NotFoundError("Image")
    elif row["source_type"] != "mock" or not row.get("mock_session_id"):
        raise NotFoundError("Image")
    return image_storage.link(db, path)
