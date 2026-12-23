"""Administration for invites."""

from __future__ import annotations

from typing import Any

from fastapi import (
    APIRouter,
    Body,
    Depends,
)
from supabase import Client

from app.core.admin_access import require_admin
from app.core.dependencies import get_db

router = APIRouter()


@router.post("/invites", status_code=201)
def create_invite(
    note: str = Body(default="", embed=True),
    max_uses: int = Body(default=1, embed=True),
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Generate a new invite code."""
    import secrets

    code = secrets.token_urlsafe(6).upper()[:8]
    row = (
        supabase.table("invites")
        .insert(
            {
                "code": code,
                "note": note or None,
                "max_uses": max_uses,
            }
        )
        .execute()
    )
    return row.data[0]


@router.get("/invites")
def list_invites(
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List all invite codes with usage stats."""
    return supabase.table("invites").select("*").order("created_at", desc=True).execute().data


@router.delete("/invites/{invite_id}", status_code=200)
def delete_invite(
    invite_id: str,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Delete an invite code."""
    supabase.table("invites").delete().eq("id", invite_id).execute()
    return {"ok": True, "id": invite_id}
