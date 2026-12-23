"""Application startup validation and worker ownership."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.core.config import Settings
from app.services import generation_worker

logger = logging.getLogger(__name__)


def validate_settings(settings: Settings) -> None:
    issues = []
    if not settings.admin_secrets_set or "change-me-in-production" in settings.admin_secrets_set:
        issues.append("Configure a private ADMIN_SECRET before serving admin requests.")
    if not settings.jwt_secret:
        issues.append("Set JWT_SECRET to enable verified offline authentication.")
    if issues and settings.app_env == "production":
        raise RuntimeError(" ".join(issues))
    for issue in issues:
        logger.warning(issue)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = app.state.settings
    validate_settings(settings)
    tasks = (
        generation_worker.start_generation_worker() if settings.generation_worker_enabled else []
    )
    app.state.generation_worker_tasks = tasks
    try:
        yield
    finally:
        await generation_worker.stop_generation_workers(tasks)
        app.state.generation_worker_tasks = []
