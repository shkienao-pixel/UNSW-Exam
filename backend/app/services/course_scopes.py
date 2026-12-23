"""Learner-specific file groups, scoped in SQL by both account and course."""

from __future__ import annotations

from postgrest.exceptions import APIError
from supabase import Client

from app.core.exceptions import AppError, NotFoundError
from app.services.course_service import _now_iso

_FIELDS = "id,course_id,name,is_default,created_at,updated_at"
_WITH_ITEMS = _FIELDS + ",scope_set_items(artifact_id)"


def _serialize(row: dict) -> dict:
    values = dict(row)
    children = values.pop("scope_set_items", None) or []
    values["artifact_ids"] = sorted({c["artifact_id"] for c in children})
    return values


def _owned(db: Client, user_id: str, course_id: str):
    return (
        db.table("scope_sets").select(_WITH_ITEMS).eq("user_id", user_id).eq("course_id", course_id)
    )


def list_scope_sets(
    db: Client, user_id: str, course_id: str, *, create_default: bool = True
) -> list[dict]:
    rows = (
        _owned(db, user_id, course_id)
        .order("is_default", desc=True)
        .order("created_at")
        .execute()
        .data
        or []
    )
    groups = [_serialize(row) for row in rows]
    if create_default and not any(g["is_default"] for g in groups):
        # Migration 023 gives every user an independent namespace.
        created = (
            db.table("scope_sets")
            .upsert(
                {
                    "course_id": course_id,
                    "user_id": user_id,
                    "name": "All Files",
                    "is_default": True,
                    "updated_at": _now_iso(),
                },
                on_conflict="course_id,user_id,name",
            )
            .execute()
            .data
            or []
        )
        if not created:
            raise AppError("无法确认默认资料范围。", 503)
        existing = next((g for g in groups if g["id"] == created[0]["id"]), None)
        default = _serialize(created[0])
        if existing:
            default["artifact_ids"] = existing["artifact_ids"]
            groups.remove(existing)
        groups.insert(0, default)
    return groups


def get_scope_set(db: Client, user_id: str, scope_set_id: int, course_id: str) -> dict:
    rows = _owned(db, user_id, course_id).eq("id", scope_set_id).limit(1).execute().data
    if not rows:
        raise NotFoundError("ScopeSet")
    return _serialize(rows[0])


def _save(query) -> dict:
    try:
        rows = query.execute().data
    except APIError as exc:
        if exc.code == "23505":
            raise AppError("该名称已被使用。", 409) from exc
        raise
    if not rows:
        raise NotFoundError("ScopeSet")
    return rows[0]


def _name(value: str) -> str:
    if not value.strip():
        raise AppError("名称不能为空。", 422)
    return value.strip()


def create_scope_set(db: Client, user_id: str, course_id: str, name: str) -> dict:
    return _serialize(
        _save(
            db.table("scope_sets").insert(
                {
                    "course_id": course_id,
                    "user_id": user_id,
                    "name": _name(name),
                    "is_default": False,
                }
            )
        )
    )


def rename_scope_set(
    db: Client, user_id: str, course_id: str, scope_set_id: int, name: str
) -> dict:
    _save(
        db.table("scope_sets")
        .update({"name": _name(name), "updated_at": _now_iso()})
        .eq("id", scope_set_id)
        .eq("user_id", user_id)
        .eq("course_id", course_id)
    )
    return get_scope_set(db, user_id, scope_set_id, course_id)


def delete_scope_set(db: Client, user_id: str, course_id: str, scope_set_id: int) -> None:
    _save(
        db.table("scope_sets")
        .delete()
        .eq("id", scope_set_id)
        .eq("user_id", user_id)
        .eq("course_id", course_id)
    )


def replace_scope_set_items(
    db: Client, user_id: str, course_id: str, scope_set_id: int, ids: list[int]
) -> dict:
    response = (
        db.rpc(
            "replace_study_scope",
            {
                "p_user_id": user_id,
                "p_course_id": course_id,
                "p_scope_id": scope_set_id,
                "p_artifact_ids": ids,
            },
        )
        .execute()
        .data
    )
    if not response:
        raise AppError("未能确认资料范围。", 503)
    if response.get("code") == "missing":
        raise NotFoundError("ScopeSet")
    if not response["ok"]:
        raise AppError("资料不属于本课程，尚未审核或尚未解锁。", 422)
    return get_scope_set(db, user_id, scope_set_id, course_id)
