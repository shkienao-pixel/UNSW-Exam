"""The Next authoring engine writes an owner's private drafts with a per-job receipt."""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, Field
from supabase import Client

from app.core.dependencies import get_db, require_member
from app.core.exceptions import AppError
from app.routers.translations import TranslateRequest, translations
from app.services import studio

router = APIRouter()


class StudioLesson(BaseModel):
    stage: dict
    scenes: list[dict]


class StudioUpdate(BaseModel):
    status: Literal["running", "succeeded", "failed"]
    step: str = Field(min_length=1, max_length=60)
    progress: int = Field(ge=0, le=100)
    message: str = Field(default="", max_length=450)
    scenes: int = Field(default=0, ge=0)
    total: int | None = Field(default=None, ge=0)
    lesson: StudioLesson | None = None


@router.post("/jobs", status_code=201)
def start_studio_job(member: dict = Depends(require_member), db: Client = Depends(get_db)) -> dict:
    return studio.begin(db, member["id"])


@router.patch("/jobs/{job_id}")
def save_studio_step(
    job_id: UUID,
    body: StudioUpdate,
    writer: UUID = Header(alias="X-Studio-Writer"),
    member: dict = Depends(require_member),
    db: Client = Depends(get_db),
) -> dict:
    if (body.status == "succeeded") != (body.lesson is not None):
        raise AppError("缺少课堂内容或任务状态不匹配。", 422)
    studio.save(db, member["id"], job_id, writer, body.model_dump())
    return {"ok": True}


@router.get("/jobs/{job_id}")
def studio_job_status(
    job_id: UUID, member: dict = Depends(require_member), db: Client = Depends(get_db)
) -> dict:
    return studio.status(db, member["id"], job_id)


@router.get("/jobs/{job_id}/classroom")
def read_studio_lesson(
    job_id: UUID, member: dict = Depends(require_member), db: Client = Depends(get_db)
) -> dict:
    return studio.lesson(db, member["id"], job_id)


@router.post("/jobs/{job_id}/translate")
def translate_studio_text(
    job_id: UUID,
    body: TranslateRequest,
    member: dict = Depends(require_member),
    db: Client = Depends(get_db),
) -> dict[str, list[str]]:
    # A standalone classroom has no course ID. Verify it belongs to this member first.
    studio.lesson(db, member["id"], job_id)
    return translations(db, body)
