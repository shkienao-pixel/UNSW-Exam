"""Minimal probes suitable for the public API."""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends
from supabase import Client

from app.core.dependencies import get_db

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/health")
def health_check(db: Client = Depends(get_db)) -> dict:
    """Liveness probe — also verifies Supabase connectivity."""
    try:
        db.table("courses").select("id").limit(1).execute()
        status = "connected"
    except Exception:
        # Provider error payloads can contain internal hostnames and credentials.
        logger.warning("Database liveness probe failed", exc_info=True)
        status = "error"
    return {"status": "ok", "supabase": status}
