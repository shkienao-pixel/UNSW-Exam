"""User- and course-scoped BlockNote documents and their image attachments."""

from __future__ import annotations

from copy import deepcopy
from typing import Any

from supabase import Client

from app.core.exceptions import AppError
from app.services import image_storage


def _scope(db: Client, user_id: str, course_id: str | None, columns: str):
    q = db.table("block_notes").select(columns).eq("user_id", user_id)
    return q.eq("course_id", course_id) if course_id else q.is_("course_id", "null")


def _page_number(page: int) -> int:
    if not 1 <= page <= 20:
        raise AppError("Page must be between 1 and 20", 422)
    return page


def _images(db: Client, user_id: str, content: list, *, reading: bool) -> list:
    """BlockNote can nest images. Persist stable object references and refresh on reads."""
    if not content:
        return []
    document = deepcopy(content)
    stack = list(document)
    pending = []
    base = image_storage.base_url()
    while stack:
        block = stack.pop()
        if not isinstance(block, dict):
            continue
        if isinstance(block.get("children"), list):
            stack.extend(block["children"])
        props = block.get("props")
        if not isinstance(props, dict) or not isinstance(props.get("url"), str):
            continue
        value = props["url"]
        if not value.startswith(base):
            continue
        key = image_storage.object_path(value, "notes", user_id)
        if not key:
            if reading:
                props["url"] = ""
                continue
            raise AppError("请使用当前账号上传的笔记图片。", 422)
        props["url"] = base + key
        if reading:
            pending.append((props, key))
    if pending:
        signed = image_storage.links(db, [key for _, key in pending])
        for props, key in pending:
            props["url"] = signed.get(key, base + key)
    return document


def get_block_note(
    supabase: Client, user_id: str, course_id: str | None = None, page: int = 1
) -> list:
    rows = (
        _scope(supabase, user_id, course_id, "content")
        .eq("page", _page_number(page))
        .limit(1)
        .execute()
        .data
    )
    return _images(supabase, user_id, rows[0]["content"], reading=True) if rows else []


def list_block_note_pages(
    supabase: Client, user_id: str, course_id: str | None = None
) -> list[int]:
    rows = _scope(supabase, user_id, course_id, "page").execute().data or []
    return sorted({r["page"] for r in rows}) or [1]


def upsert_block_note(
    supabase: Client, user_id: str, content: list[Any], course_id: str | None = None, page: int = 1
) -> None:
    result = supabase.rpc(
        "save_block_note",
        {
            "p_user_id": user_id,
            "p_course_id": course_id or None,
            "p_page": _page_number(page),
            "p_content": _images(supabase, user_id, content, reading=False),
        },
    ).execute()
    if not result.data:
        raise AppError("Note save was not confirmed", 503)


def upload_block_image(
    supabase: Client, user_id: str, image_bytes: bytes, content_type: str
) -> str:
    return image_storage.upload_image(supabase, "notes", user_id, image_bytes, content_type)
