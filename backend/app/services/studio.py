"""Durable state for the standalone Next classroom authoring flow."""

from datetime import datetime, timedelta, timezone
from uuid import UUID

from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import AppError, NotFoundError, RateLimitError


def _cutoff(now: datetime) -> datetime:
    return now - timedelta(minutes=30)


def begin(db: Client, user: str) -> dict:
    receipt = (
        db.rpc(
            "begin_studio_job",
            {"p_user_id": user, "p_limit": get_settings().generation_max_inflight_per_user},
        )
        .execute()
        .data
    )
    if not isinstance(receipt, dict):
        raise AppError("未能创建课堂。", 503)
    if receipt.get("code") == "busy":
        raise RateLimitError("请等待之前的课堂生成完成。")
    if not receipt.get("ok") or not receipt.get("id") or not receipt.get("writer"):
        raise AppError("未能创建课堂。", 503)
    return {"id": receipt["id"], "writer": receipt["writer"]}


def save(db: Client, user: str, job_id: UUID, writer: UUID, values: dict) -> None:
    now = datetime.now(timezone.utc)
    values = {**values, "updated_at": now.isoformat()}
    if values.get("lesson") is not None:
        lesson = values["lesson"]
        stage = lesson["stage"]
        scenes = lesson["scenes"]
        if (
            not scenes
            or stage.get("id") != str(job_id)
            or not stage.get("name")
            or any(
                s.get("stageId") != str(job_id)
                or not isinstance(s.get("content"), dict)
                or s.get("type") not in ("slide", "quiz", "interactive", "pbl")
                for s in scenes
            )
        ):
            raise AppError("课堂内容不完整。", 422)
        values.update(
            step="completed",
            progress=100,
            scenes=len(scenes),
            total=len(scenes),
            message="Classroom generation completed",
            lesson={
                "id": str(job_id),
                "stage": stage,
                "scenes": scenes,
                "createdAt": now.isoformat(),
            },
        )
    elif values["status"] == "failed":
        values.update(step="failed", message="Classroom generation failed")
    elif values["progress"] >= 100 or values["step"] in {"completed", "failed", "queued"}:
        raise AppError("无效的生成进度。", 422)
    query = (
        db.table("studio_jobs")
        .update(values)
        .eq("user_id", user)
        .eq("id", str(job_id))
        .eq("writer", str(writer))
        .in_("status", ["queued", "running"])
        .gte("updated_at", _cutoff(now).isoformat())
    )
    if values["status"] == "running":
        query = query.lte("progress", values["progress"])
    if not query.execute().data:
        raise AppError("课堂任务已关闭或不可用。", 409)


def _load(db: Client, user: str, job_id: UUID, fields: str) -> dict:
    rows = (
        db.table("studio_jobs")
        .select(fields)
        .eq("id", str(job_id))
        .eq("user_id", user)
        .limit(1)
        .execute()
        .data
    )
    if not rows:
        raise NotFoundError("Classroom")
    return rows[0]


def status(db: Client, user: str, job_id: UUID) -> dict:
    job = _load(db, user, job_id, "id,status,step,progress,message,scenes,total,updated_at")
    if job["status"] in ("queued", "running") and datetime.fromisoformat(
        job["updated_at"]
    ) < _cutoff(datetime.now(timezone.utc)):
        job.update(status="failed", step="failed", message="Generation timed out")
    return job


def lesson(db: Client, user: str, job_id: UUID) -> dict:
    job = _load(db, user, job_id, "status,lesson")
    if job["status"] != "succeeded" or not job.get("lesson"):
        raise NotFoundError("Classroom")
    return job["lesson"]
