"""Course material records and upload ownership."""

from __future__ import annotations

import logging
from typing import Any

from supabase import Client

from app.core.exceptions import AppError, NotFoundError
from app.services.course_service import _now_iso

logger = logging.getLogger(__name__)
_ARTIFACT_COLS = (
    "id, course_id, user_id, file_name, file_hash, file_path, file_type, doc_type, status, "
    "storage_path, storage_url, reject_reason, uploaded_by, created_at, week"
)


def list_artifacts(
    supabase: Client,
    user_id: str,
    course_id: str,
    status: str | None = "approved",
) -> list[dict[str, Any]]:
    q = (
        supabase.table("artifacts")
        .select(_ARTIFACT_COLS)
        .eq("course_id", course_id)
        .order("created_at", desc=False)
    )
    status = status or "approved"
    q = q.eq("status", status)
    # For non-approved statuses, show only the user's own files
    if status and status != "approved":
        q = q.or_(f"user_id.eq.{user_id},uploaded_by.eq.{user_id}")
    return q.execute().data or []


def list_all_artifacts_admin(
    supabase: Client,
    status: str | None = None,
    course_id: str | None = None,
) -> list[dict[str, Any]]:
    """Admin-only: list artifacts across all users."""
    q = (
        supabase.table("artifacts")
        .select(_ARTIFACT_COLS + ", extraction_status")
        .order("created_at", desc=True)
    )
    if status:
        q = q.eq("status", status)
    if course_id:
        q = q.eq("course_id", course_id)
    return q.execute().data or []


def list_artifacts_by_ids(
    supabase: Client, user_id: str, course_id: str, artifact_ids: list[int]
) -> list[dict[str, Any]]:
    """Return artifacts by IDs within a course. No user_id filter — admin-uploaded artifacts (user_id=NULL) must be visible."""
    if not artifact_ids:
        return []
    return (
        supabase.table("artifacts")
        .select(_ARTIFACT_COLS)
        .eq("course_id", course_id)
        .in_("id", artifact_ids)
        .execute()
    ).data or []


def save_artifact(
    supabase: Client,
    user_id: str | None,
    course_id: str,
    file_name: str,
    file_hash: str,
    file_type: str = "pdf",
    doc_type: str = "lecture",
    status: str = "approved",
    storage_path: str | None = None,
    storage_url: str | None = None,
    file_path: str | None = None,
    uploaded_by: str | None = None,
) -> dict[str, Any]:
    now = _now_iso()
    payload: dict[str, Any] = {
        "course_id": course_id,
        "file_name": file_name,
        "file_hash": file_hash,
        "file_type": file_type,
        "doc_type": doc_type,
        "status": status,
        "created_at": now,
    }
    if user_id is not None:
        payload["user_id"] = user_id
    if storage_path is not None:
        payload["storage_path"] = storage_path
    if storage_url is not None:
        payload["storage_url"] = storage_url
    if file_path is not None:
        payload["file_path"] = file_path
    if uploaded_by is not None:
        payload["uploaded_by"] = uploaded_by

    # 只对「同一上传者」去重：同一用户重复上传相同文件时返回现有记录，
    # 避免产生多余行。不同用户上传相同内容必须各自创建独立记录，
    # 否则会跨用户泄露审核状态、storage_url 及权限边界。
    effective_uploader = uploaded_by or user_id
    if effective_uploader:
        existing = (
            supabase.table("artifacts")
            .select("*")
            .eq("course_id", course_id)
            .eq("file_hash", file_hash)
            .eq("uploaded_by", effective_uploader)
            .limit(1)
            .execute()
        )
        if existing.data:
            return existing.data[0]

    try:
        resp = supabase.table("artifacts").insert(payload).execute()
    except Exception as exc:
        raise AppError(
            "无法保存资料，请检查是否已上传。",
            409 if getattr(exc, "code", None) == "23505" else 503,
        ) from exc

    if not resp.data:
        raise AppError("Failed to save artifact record")
    return resp.data[0]


def delete_artifact(
    supabase: Client, user_id: str | None, course_id: str, artifact_id: int
) -> None:
    """Delete an artifact DB record.

    user_id may be None for admin-uploaded files — in that case we skip the
    user_id filter and rely on id+course_id uniqueness (fixes #8).
    """
    q = supabase.table("artifacts").delete().eq("id", artifact_id).eq("course_id", course_id)
    if user_id is not None:
        q = q.eq("user_id", user_id)
    if not q.execute().data:
        raise NotFoundError("Artifact")
