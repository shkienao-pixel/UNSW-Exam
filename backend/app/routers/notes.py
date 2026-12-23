"""Notes routes: block-note editor."""

from __future__ import annotations

from typing import Any, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool
from supabase import Client

from app.core.dependencies import get_db, require_member
from app.services import image_storage, notes_service

router = APIRouter()


class UpsertBlockNoteRequest(BaseModel):
    content: List[Any]
    course_id: Optional[str] = None
    page: int = 1


@router.get("/notes/block/pages")
def get_block_note_pages(
    course_id: Optional[str] = None,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    pages = notes_service.list_block_note_pages(supabase, current_user["id"], course_id)
    return {"pages": pages}


@router.get("/notes/block")
def get_block_note(
    course_id: Optional[str] = None,
    page: int = 1,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    content = notes_service.get_block_note(supabase, current_user["id"], course_id, page)
    return {"content": content}


@router.put("/notes/block")
def upsert_block_note(
    body: UpsertBlockNoteRequest,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    notes_service.upsert_block_note(
        supabase, current_user["id"], body.content, body.course_id, body.page
    )
    return {"ok": True}


@router.post("/notes/block/upload")
async def upload_block_image(
    image: UploadFile = File(...),
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Upload an image for use inside BlockNote editor. Returns the temporary URL."""
    content_type = image.content_type or "image/jpeg"
    if content_type not in image_storage.IMAGE_EXTENSIONS:
        raise HTTPException(status_code=400, detail="仅支持 JPEG / PNG / WebP / GIF 格式")
    data = await image.read(image_storage.MAX_BYTES + 1)
    if len(data) > image_storage.MAX_BYTES:
        raise HTTPException(status_code=400, detail="图片大小不能超过 10 MB")
    url = await run_in_threadpool(
        notes_service.upload_block_image, supabase, current_user["id"], data, content_type
    )
    return {"url": url}
