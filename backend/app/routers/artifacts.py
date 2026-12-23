"""Artifact routes — file upload and management."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Response, UploadFile
from supabase import Client

from app.core.dependencies import get_current_user, get_db, require_member
from app.models.course import VALID_DOC_TYPES as _VALID_DOC_TYPES
from app.models.course import ArtifactOut
from app.services import purchases
from app.services.artifact_service import (
    read_upload,
    remove_artifact,
    store_file,
    store_url,
)
from app.services.course_files import list_artifacts
from app.services.course_service import get_course
from app.services.file_links import freshen_artifact_urls, permitted_ids, read_link

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/{course_id}/artifacts", response_model=list[ArtifactOut])
def get_artifacts(
    course_id: str,
    status: str = "approved",
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List artifacts for a course. Defaults to approved only.

    Files uploaded by others are locked by default:
    storage_url is hidden and is_locked=True until the user unlocks with credits.
    Files the user uploaded themselves are always accessible.
    """
    get_course(supabase, course_id)
    arts = list_artifacts(supabase, current_user["id"], course_id, status=status)

    permitted = permitted_ids(supabase, current_user["id"], arts)
    visible = [{**row, "is_locked": row["id"] not in permitted} for row in arts]
    return freshen_artifact_urls(supabase, visible)


@router.get("/{course_id}/artifacts/{artifact_id}/link")
def material_link(
    course_id: str,
    artifact_id: int,
    response: Response,
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> dict:
    """Recheck access and renew an expiring download URL. Does not unlock the file."""
    response.headers["Cache-Control"] = "private, no-store"
    return read_link(supabase, current_user["id"], course_id, artifact_id)


@router.post("/{course_id}/artifacts", response_model=ArtifactOut, status_code=201)
def upload_artifact(
    course_id: str,
    file: UploadFile = File(...),
    doc_type: str = Form("lecture"),
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """User upload — goes to pending review queue."""
    get_course(supabase, course_id)
    file_bytes = read_upload(file.file)
    if doc_type not in _VALID_DOC_TYPES:
        doc_type = "lecture"
    return store_file(
        supabase=supabase,
        user_id=current_user["id"],
        course_id=course_id,
        file_name=file.filename or "upload.bin",
        file_bytes=file_bytes,
        status="pending",
        uploaded_by=current_user["id"],
        doc_type=doc_type,
    )


@router.post("/{course_id}/artifacts/url", response_model=ArtifactOut, status_code=201)
def add_url_artifact(
    course_id: str,
    url: str = Body(..., embed=True),
    display_name: str = Body(default="", embed=True),
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """User submits a URL reference — goes to pending."""
    get_course(supabase, course_id)
    return store_url(
        supabase=supabase,
        user_id=current_user["id"],
        course_id=course_id,
        url=url,
        display_name=display_name,
        status="pending",
    )


@router.post("/{course_id}/artifacts/{artifact_id}/unlock", status_code=200)
def unlock_artifact(
    course_id: str,
    artifact_id: int,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """花积分解锁文件的深度解析权限（幂等：已解锁则直接返回）。"""
    get_course(supabase, course_id)
    return purchases.unlock_files(supabase, current_user["id"], course_id, artifact_id)


@router.post("/{course_id}/artifacts/unlock-all", status_code=200)
def unlock_all_artifacts(
    course_id: str,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """一次性花积分解锁本课程所有锁定文件（幂等：已解锁的不重复扣费）。

    返回 { ok, locked_count, unlocked_count, credits_spent }
    """
    get_course(supabase, course_id)
    return purchases.unlock_files(supabase, current_user["id"], course_id)


@router.patch("/{course_id}/artifacts/{artifact_id}/doc-type", response_model=ArtifactOut)
def update_artifact_doc_type(
    course_id: str,
    artifact_id: int,
    doc_type: str = Body(..., embed=True),
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """上传者修改自己文件的分类，并异步同步 ChromaDB 向量元数据。

    RAG Sync 架构：
      1. UPDATE artifacts.doc_type → Supabase (同步、快速)
      2. UPDATE ChromaDB chunk metadata → 后台任务 (非阻塞、无重新向量化)
    ChromaDB 只更新 metadata 字段，不重新 embed，零成本。
    """
    if doc_type not in _VALID_DOC_TYPES:
        raise HTTPException(
            status_code=422, detail=f"Invalid doc_type. Must be one of: {sorted(_VALID_DOC_TYPES)}"
        )

    # 仅允许上传者修改自己的文件
    row = (
        supabase.table("artifacts")
        .select("*")
        .eq("id", artifact_id)
        .eq("course_id", course_id)
        .execute()
    )
    if not row.data:
        raise HTTPException(status_code=404, detail="Artifact not found")
    art = row.data[0]
    if art.get("user_id") != current_user["id"]:
        raise HTTPException(status_code=403, detail="Only the uploader can change the category")

    # Step 1: 更新关系型数据库
    supabase.table("artifacts").update({"doc_type": doc_type}).eq("id", artifact_id).execute()
    updated = supabase.table("artifacts").select("*").eq("id", artifact_id).execute().data[0]

    # Step 2: 异步同步 ChromaDB 向量元数据（非阻塞）
    try:
        import threading

        from app.services.retrieval.vectors import sync_artifact_doc_type

        threading.Thread(
            target=sync_artifact_doc_type,
            args=(course_id, artifact_id, doc_type),
            daemon=True,
        ).start()
    except Exception:
        pass  # RAG sync 失败不影响主流程

    return freshen_artifact_urls(supabase, [{**updated, "is_locked": False}])[0]


@router.delete("/{course_id}/artifacts/{artifact_id}", status_code=200)
def delete_artifact_route(
    course_id: str,
    artifact_id: int,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    get_course(supabase, course_id)
    from app.services.course_files import list_artifacts_by_ids

    rows = list_artifacts_by_ids(supabase, current_user["id"], course_id, [artifact_id])
    if not rows or rows[0].get("user_id") != current_user["id"]:
        raise HTTPException(status_code=404, detail="Artifact not found")
    storage_path = rows[0].get("storage_path")
    remove_artifact(supabase, current_user["id"], course_id, artifact_id, storage_path)
    return {"ok": True, "id": artifact_id}
