"""Background generation worker for persistent job execution."""

from __future__ import annotations

import asyncio
import logging
import os
import socket
from typing import Any

from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import InsufficientCreditsError
from app.core.supabase_client import get_supabase
from app.harness.factory import make_generation_harness
from app.harness.types import GenerationRequest
from app.services import job_service, study_progress

# ── 同一主机上只启动一个生成调度循环 ──────
# 使用 fcntl 文件排他锁（Linux/macOS），Windows 开发环境 fallback 为始终允许
try:
    import fcntl as _fcntl

    _HAS_FCNTL = True
except ImportError:
    _HAS_FCNTL = False

_worker_lock_fd = None  # 保持引用防止 GC 释放锁


def _try_acquire_worker_lock() -> bool:
    """尝试获取排他文件锁，成功则本进程成为唯一的 generation worker。"""
    global _worker_lock_fd
    if not _HAS_FCNTL:
        return True  # Windows 开发环境：直接允许
    lock_path = "/tmp/exammaster_generation_worker.lock"
    fd = None
    try:
        fd = open(lock_path, "a")
        _fcntl.flock(fd, _fcntl.LOCK_EX | _fcntl.LOCK_NB)
        _worker_lock_fd = fd  # 防止 GC 关闭文件（会自动释放锁）
        return True
    except OSError:
        if fd is not None:
            fd.close()
        return False


logger = logging.getLogger(__name__)


def _request(job: dict[str, Any]) -> GenerationRequest:
    payload = job.get("request_payload") or {}
    return GenerationRequest(
        user_id=job["user_id"],
        course_id=job["course_id"],
        job_type=job["job_type"],
        job_id=job["id"],
        claim_id=job["claim_id"],
        scope_set_id=payload.get("scope_set_id"),
        artifact_ids=payload.get("artifact_ids"),
        num_questions=int(payload.get("num_questions", 10)),
        exclude_topics=list(payload.get("exclude_topics") or []),
        extra={
            key: payload[key] for key in ("num_mcq", "num_short", "session_id") if key in payload
        },
    )


async def _run_job(db: Client, job: dict[str, Any], worker_id: str) -> None:
    try:
        if job["job_type"] == "classroom":
            from app.services.classroom_service import compose_lesson

            lesson = await compose_lesson(db, job)
            await asyncio.to_thread(
                job_service.complete_job,
                db,
                job["id"],
                job["claim_id"],
                job["user_id"],
                "classroom",
                lesson,
            )
        else:
            request = _request(job)
            harness = make_generation_harness(request.job_type, mode="async_job")

            def milestone(value: int) -> None:
                try:
                    job_service.set_progress(db, job, value)
                except job_service.LostClaim:
                    raise
                except Exception as exc:
                    # A temporary progress update error cannot turn a complete set into a failure.
                    logger.warning("study progress unavailable (%s)", type(exc).__name__)

            with study_progress.reporting(milestone):
                await harness.run_async(db, request)
        logger.info("generation done worker=%s job=%s", worker_id, job["id"])
        return
    except job_service.LostClaim:
        logger.info("ignoring stale result job=%s", job["id"])
        return
    except InsufficientCreditsError as error:
        message = error.detail
    except Exception as exc:
        logger.error(
            "generation failed worker=%s job=%s reason=%s", worker_id, job["id"], type(exc).__name__
        )
        message = "生成失败，请稍后重试。"
    # A lost response from complete_generation is safe: the database will
    # reject any failure transition (and refund) if commit already succeeded.
    await asyncio.to_thread(job_service.fail_job, db, job, message)


async def _dispatch_loop(worker_id: str) -> None:
    cfg = get_settings()
    db = get_supabase()
    inflight: set[asyncio.Task] = set()
    poll_interval = max(0.2, float(cfg.generation_worker_poll_interval))
    max_concurrency = max(1, int(cfg.generation_worker_max_concurrency))
    stale_reclaim_every = max(5.0, poll_interval * 10.0)
    last_reclaim = 0.0

    logger.info(
        "generation worker started id=%s max_concurrency=%s poll=%.2fs",
        worker_id,
        max_concurrency,
        poll_interval,
    )

    try:
        while True:
            now = asyncio.get_running_loop().time()
            if now - last_reclaim >= stale_reclaim_every:
                try:
                    reclaimed = await asyncio.to_thread(
                        job_service.reclaim_stale_processing_jobs,
                        db,
                        int(cfg.generation_job_timeout_seconds),
                    )
                    if reclaimed:
                        logger.warning("reclaimed %s stale processing jobs", reclaimed)
                except Exception as exc:
                    logger.warning("stale-job reclaim failed: %s", exc)
                last_reclaim = now

            while len(inflight) < max_concurrency:
                try:
                    job = await asyncio.to_thread(job_service.claim_next_pending_job, db)
                except Exception as exc:
                    logger.warning("job claim failed: %s", exc)
                    break
                if not job:
                    break
                task = asyncio.create_task(_run_job(db, job, worker_id))
                inflight.add(task)

            if not inflight:
                await asyncio.sleep(poll_interval)
                continue

            done, _ = await asyncio.wait(
                inflight, timeout=poll_interval, return_when=asyncio.FIRST_COMPLETED
            )
            inflight.difference_update(done)
            for task in done:
                try:
                    task.result()
                except Exception:
                    logger.exception("unexpected unhandled exception in generation worker task")
    except asyncio.CancelledError:
        logger.info("generation worker stopping id=%s", worker_id)
        for task in inflight:
            task.cancel()
        if inflight:
            await asyncio.gather(*inflight, return_exceptions=True)
        raise


def start_generation_worker() -> list[asyncio.Task]:
    """Start generation worker task(s) for this process.

    With ``--workers N`` uvicorn spawns N independent processes; each calls
    this function on startup.  We use a file lock so only one process actually
    runs the worker loop — the others skip silently.  This prevents N×4=32
    concurrent LLM calls that would exhaust the API key rate limits.
    """
    cfg = get_settings()
    if not cfg.generation_worker_enabled:
        logger.info("generation worker disabled by config")
        return []
    if os.getenv("PYTEST_CURRENT_TEST"):
        logger.info("generation worker disabled under pytest")
        return []

    if not _try_acquire_worker_lock():
        logger.info(
            "generation worker: lock held by another process (pid=%s), skipping", os.getpid()
        )
        return []

    worker_id = f"{socket.gethostname()}-{os.getpid()}"
    logger.info("generation worker acquired lock, running in pid=%s", os.getpid())
    task = asyncio.create_task(_dispatch_loop(worker_id), name=f"generation-worker-{worker_id}")
    return [task]


async def stop_generation_workers(tasks: list[asyncio.Task]) -> None:
    global _worker_lock_fd
    for task in tasks:
        task.cancel()
    if tasks:
        await asyncio.gather(*tasks, return_exceptions=True)
        if _worker_lock_fd is not None:
            _worker_lock_fd.close()
            _worker_lock_fd = None
