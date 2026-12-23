"""Administration for materials."""

from __future__ import annotations

from typing import Any

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Body,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
)
from supabase import Client

from app.core.admin_access import require_admin
from app.core.dependencies import get_db
from app.models.course import VALID_DOC_TYPES as _VALID_DOC_TYPES
from app.models.course import AdminArtifactOut, ArtifactOut
from app.services import moderation
from app.services.artifact_service import (
    read_upload,
    remove_artifact,
    store_file,
    store_url,
)
from app.services.course_files import list_all_artifacts_admin
from app.services.file_links import freshen_artifact_urls
from app.services.material_tasks import extract_paper, index_material

try:
    from app.services.retrieval.indexing import purge_artifact_chunks as _purge_chunks
    from app.services.retrieval.vectors import sync_artifact_doc_type as _sync_doc_type
except ImportError:
    _sync_doc_type = None
    _purge_chunks = None


router = APIRouter()


@router.get("/artifacts", response_model=list[AdminArtifactOut])
def list_pending_artifacts(
    status: str = "pending",
    course_id: str | None = None,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List artifacts by status (default: pending review)."""
    rows = list_all_artifacts_admin(supabase, status=status, course_id=course_id)
    return freshen_artifact_urls(supabase, rows)


@router.patch("/artifacts/{artifact_id}/approve", response_model=ArtifactOut)
def approve_artifact(
    artifact_id: int,
    background_tasks: BackgroundTasks,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Approve a user-uploaded file — triggers background RAG indexing."""
    art, changed = moderation.material(supabase, artifact_id, "approved")
    if changed:
        background_tasks.add_task(index_material, supabase, art)
        background_tasks.add_task(extract_paper, supabase, art)
    return art


@router.patch("/artifacts/{artifact_id}/doc-type", response_model=ArtifactOut)
def update_artifact_doc_type(
    artifact_id: int,
    background_tasks: BackgroundTasks,
    doc_type: str = Body(embed=True),
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Update the semantic doc_type label of an existing artifact.

    Two-step metadata sync:
      Step 1 — UPDATE artifacts.doc_type in Supabase (relational DB, synchronous)
      Step 2 — UPDATE ChromaDB chunk metadata doc_type (vector store, background non-blocking)

    ChromaDB sync patches only the metadata field — no Embedding API calls, zero cost.
    """
    if doc_type not in _VALID_DOC_TYPES:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid doc_type '{doc_type}'. Must be one of: {sorted(_VALID_DOC_TYPES)}",
        )

    # Step 1: 更新关系型数据库（同步）
    # supabase-py 在某些版本 update().eq() 返回 SyncFilterRequestBuilder，不支持 .select()
    # 改为先 update 再单独 select 取回完整行
    (supabase.table("artifacts").update({"doc_type": doc_type}).eq("id", artifact_id).execute())
    fetch = supabase.table("artifacts").select("*").eq("id", artifact_id).execute()
    if not fetch.data:
        raise HTTPException(status_code=404, detail="Artifact not found")

    artifact = fetch.data[0]

    # Step 2: 同步 ChromaDB 向量元数据（后台非阻塞，失败不影响响应）
    if _sync_doc_type is not None:
        background_tasks.add_task(_sync_doc_type, artifact["course_id"], artifact_id, doc_type)

    return artifact


@router.patch("/artifacts/{artifact_id}/week")
def update_artifact_week(
    artifact_id: int,
    week: int | None = Body(embed=True),
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict:
    if week is not None and not (1 <= week <= 10):
        raise HTTPException(status_code=422, detail="week must be 1-10 or null")
    (supabase.table("artifacts").update({"week": week}).eq("id", artifact_id).execute())
    fetch = supabase.table("artifacts").select("*").eq("id", artifact_id).execute()
    if not fetch.data:
        raise HTTPException(status_code=404, detail="Artifact not found")
    return fetch.data[0]


@router.patch("/artifacts/{artifact_id}/reject", response_model=ArtifactOut)
def reject_artifact(
    artifact_id: int,
    background_tasks: BackgroundTasks,
    reason: str = Body(default="", embed=True),
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Reject a user-uploaded file with optional reason.

    Circuit-breaker: purges ChromaDB vectors + artifact_chunks in background
    so the rejected file never pollutes the RAG knowledge base.
    """
    art, changed = moderation.material(supabase, artifact_id, "rejected", reason or None)
    if changed and _purge_chunks is not None:
        background_tasks.add_task(_purge_chunks, supabase, art["course_id"], artifact_id)
    return art


# ── Admin Direct Upload (bypasses review) ─────────────────────────────────────


@router.post("/courses/{course_id}/artifacts", response_model=ArtifactOut, status_code=201)
def admin_upload_file(
    course_id: str,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    doc_type: str = Form("lecture"),
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Admin uploads a file directly — immediately approved, triggers RAG indexing."""
    file_bytes = read_upload(file.file)
    if doc_type not in _VALID_DOC_TYPES:
        doc_type = "lecture"
    art = store_file(
        supabase=supabase,
        user_id=None,
        course_id=course_id,
        file_name=file.filename or "upload.bin",
        file_bytes=file_bytes,
        status="approved",
        uploaded_by=None,
        doc_type=doc_type,
    )
    background_tasks.add_task(index_material, supabase, art)
    background_tasks.add_task(extract_paper, supabase, art)
    return art


@router.post("/courses/{course_id}/artifacts/url", response_model=ArtifactOut, status_code=201)
def admin_add_url(
    course_id: str,
    url: str = Body(..., embed=True),
    display_name: str = Body(default="", embed=True),
    doc_type: str = Body(default="other", embed=True),
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Admin adds a URL reference — immediately approved (no text to index)."""
    if doc_type not in _VALID_DOC_TYPES:
        doc_type = "other"
    return store_url(
        supabase=supabase,
        user_id=None,
        course_id=course_id,
        url=url,
        display_name=display_name,
        status="approved",
        doc_type=doc_type,
    )


# ── RAG Index Management ───────────────────────────────────────────────────────


@router.post("/courses/{course_id}/reindex")
def reindex_course(
    course_id: str,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Reprocess all approved artifacts in a course (clean → chunk → embed).
    Synchronous — may take several minutes for large courses.
    """
    from app.services.retrieval.indexing import reindex_course as _reindex

    result = _reindex(supabase, course_id)
    return {"ok": True, "course_id": course_id, **result}


@router.delete("/artifacts/{artifact_id}", status_code=200)
def admin_delete_artifact(
    artifact_id: int,
    course_id: str,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    rows = list_all_artifacts_admin(supabase, course_id=course_id)
    row = next((r for r in rows if r["id"] == artifact_id), None)
    if not row:
        raise HTTPException(status_code=404, detail="Artifact not found in this course")
    storage_path = row.get("storage_path")
    user_id = row.get("user_id")
    remove_artifact(supabase, user_id, course_id, artifact_id, storage_path)
    return {"ok": True, "id": artifact_id}
