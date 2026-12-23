"""互动课堂路由。

POST /classroom/generate            — 启动生成（扣积分 + 后台任务）
GET  /classroom/jobs/{job_id}       — 轮询 job 状态
GET  /classroom/{classroom_id}      — 获取课堂数据
GET  /classroom/list/{course_id}    — 列出历史课堂
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel
from supabase import Client

from app.core.dependencies import get_current_user, get_db, require_member
from app.services import generation_queue, job_service
from app.services.classroom_service import get_classroom, lesson_status, list_classrooms

router = APIRouter()


class GenerateRequest(BaseModel):
    course_id: str
    artifact_ids: list[int]


@router.post("/classroom/generate")
def start_classroom_generation(
    body: GenerateRequest,
    current_user: dict = Depends(require_member),
    db: Client = Depends(get_db),
    request_id: UUID | None = Header(default=None, alias="Idempotency-Key"),
) -> dict[str, Any]:
    if not body.artifact_ids:
        raise HTTPException(status_code=400, detail="请选择至少一个 PDF 文件")
    receipt = generation_queue.submit(
        db,
        current_user["id"],
        body.course_id,
        "classroom",
        {"artifact_ids": body.artifact_ids},
        request_id,
    )
    return {**receipt, "status": "queued", "message": "已提交，正在生成…"}


@router.get("/classroom/jobs/{job_id}")
def poll_job(
    job_id: str,
    current_user: dict = Depends(get_current_user),
    db: Client = Depends(get_db),
) -> dict[str, Any]:
    job = job_service.get_job(db, job_id, current_user["id"], job_type="classroom")
    if not job:
        raise HTTPException(status_code=404, detail="job not found")
    return lesson_status(job)


@router.get("/classroom/list/{course_id}")
def list_course_classrooms(
    course_id: str,
    current_user: dict = Depends(get_current_user),
    db: Client = Depends(get_db),
) -> list[dict]:
    return list_classrooms(db, current_user["id"], course_id)


@router.get("/classroom/{classroom_id}")
def get_classroom_detail(
    classroom_id: str,
    current_user: dict = Depends(get_current_user),
    db: Client = Depends(get_db),
) -> dict[str, Any]:
    classroom = get_classroom(db, classroom_id, current_user["id"])
    if not classroom:
        raise HTTPException(status_code=404, detail="classroom not found")
    return classroom
