"""Admission and read-only recovery for paid study jobs. See migration 044."""

from __future__ import annotations

from typing import Literal
from uuid import UUID, uuid4

from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import AppError, NotFoundError, RateLimitError
from app.services import credit_service

JobType = Literal["quiz", "flashcards", "exam_mock", "classroom"]


def submit(
    db: Client,
    user_id: str,
    course_id: str,
    kind: JobType,
    payload: dict,
    request_id: UUID | None = None,
) -> dict[str, str]:
    if kind == "exam_mock":
        payload = {**payload, "session_id": str(uuid4())}
    elif kind == "classroom":
        payload = {"artifact_ids": list(dict.fromkeys(payload["artifact_ids"]))}

    result = credit_service.receipt(
        db,
        "submit_generation",
        {
            "p_user_id": user_id,
            "p_course_id": course_id,
            "p_job_type": kind,
            "p_request_id": str(request_id) if request_id else None,
            "p_payload": payload,
            "p_max_inflight": get_settings().generation_max_inflight_per_user,
            "p_classroom_price": credit_service.COSTS["gen_classroom"],
        },
    )
    if result.get("code") == "busy":
        raise RateLimitError("已有多个任务正在生成，完成后再试。")
    if result.get("code") == "conflict":
        raise AppError("请求编号与之前的任务不匹配，请查看历史记录。", 409)
    if result.get("code") == "unavailable":
        raise AppError("所选 PDF 暂不可用，请重新选择。")
    if (
        not result["ok"]
        or not result.get("job_id")
        or (kind == "exam_mock" and not result.get("session_id"))
    ):
        raise AppError("未能确认提交状态，请稍后查看。", 503)
    receipt = {"job_id": result["job_id"]}
    if kind == "exam_mock":
        # A replay may return the earlier session rather than this attempt's new UUID.
        receipt["session_id"] = result["session_id"]
    return receipt


def find_request(db: Client, user_id: str, course_id: str, request_id: UUID) -> dict[str, str]:
    rows = (
        db.table("generation_jobs")
        .select("id,job_type,request_payload")
        .eq("user_id", user_id)
        .eq("course_id", course_id)
        .eq("request_id", str(request_id))
        .limit(1)
        .execute()
        .data
    )
    if not rows:
        raise NotFoundError("Job")
    job = rows[0]
    receipt = {"job_id": job["id"], "job_type": job["job_type"]}
    if job["job_type"] == "exam_mock":
        receipt["session_id"] = job["request_payload"]["session_id"]
    return receipt
