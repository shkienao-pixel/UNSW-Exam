"""User feedback endpoints.

User-facing:
  POST /feedback                   — submit feedback (requires auth)

Admin-only:
  GET  /admin/feedback             — list all feedback, newest first
  GET  /admin/feedback/ai-summary  — AI triage report via DeepSeek
  PATCH /admin/feedback/{id}       — update status (pending → in_progress → resolved)
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from supabase import Client

from app.core.admin_access import require_feedback_admin
from app.core.dependencies import get_current_user, get_db
from app.services import feedback_summary, moderation

router = APIRouter()


# ── Schemas ────────────────────────────────────────────────────────────────────


class FeedbackCreate(BaseModel):
    content: str = Field(min_length=1, max_length=2000)
    page_url: str = Field(min_length=1, max_length=500)


class FeedbackStatusUpdate(BaseModel):
    status: str = Field(pattern=r"^(pending|in_progress|resolved|adopted)$")


# ── User endpoint ──────────────────────────────────────────────────────────────


@router.post("/feedback", status_code=201)
def submit_feedback(
    body: FeedbackCreate,
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Submit feedback from any page. page_url is captured client-side."""
    resp = (
        supabase.table("user_feedback")
        .insert(
            {
                "user_id": current_user["id"],
                "content": body.content,
                "page_url": body.page_url,
            }
        )
        .execute()
    )
    row = (resp.data or [{}])[0]
    if not row.get("id"):
        raise HTTPException(status_code=503, detail="Feedback submission was not confirmed.")
    return {"ok": True, "id": row["id"]}


# ── Admin endpoints ────────────────────────────────────────────────────────────


@router.get("/admin/feedback")
def list_feedback(
    status: str | None = None,
    limit: int = 100,
    offset: int = 0,
    _: None = Depends(require_feedback_admin),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List feedback, newest first. Optional ?status= filter. Max 200 per page."""
    limit = max(1, min(limit, 200))
    q = (
        supabase.table("user_feedback")
        .select("id, user_id, content, page_url, status, created_at")
        .order("created_at", desc=True)
        .order("id", desc=True)
        .range(offset, offset + limit - 1)
    )
    if status:
        q = q.eq("status", status)
    return q.execute().data or []


@router.get("/admin/feedback/ai-summary")
def ai_feedback_summary(
    _: None = Depends(require_feedback_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Call DeepSeek to triage pending feedback and return a Markdown PM report."""
    return feedback_summary.summarize(supabase)


@router.patch("/admin/feedback/{feedback_id}")
def update_feedback_status(
    feedback_id: str,
    body: FeedbackStatusUpdate,
    _: None = Depends(require_feedback_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Update feedback status. Returns updated row.

    When status is set to 'adopted', the submitter earns +1 credit.
    """
    return {"ok": True, **moderation.feedback(supabase, feedback_id, body.status)}
