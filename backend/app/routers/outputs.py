"""Output (AI-generated content) routes."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from supabase import Client

from app.core.dependencies import get_current_user, get_db, require_member
from app.models.course import OutputOut
from app.services.course_outputs import delete_output, get_output, list_outputs
from app.services.course_service import get_course

router = APIRouter()


@router.get("/{course_id}/outputs", response_model=list[OutputOut])
def get_outputs(
    course_id: str,
    output_type: str = Query(""),
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    get_course(supabase, course_id)
    outputs = list_outputs(supabase, current_user["id"], course_id, output_type)
    return outputs


@router.get("/{course_id}/outputs/{output_id}", response_model=OutputOut)
def get_output_by_id(
    course_id: str,
    output_id: int,
    current_user: dict = Depends(get_current_user),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    get_course(supabase, course_id)
    return get_output(supabase, current_user["id"], course_id, output_id)


@router.delete("/{course_id}/outputs/{output_id}", status_code=200)
def del_output(
    course_id: str,
    output_id: int,
    current_user: dict = Depends(require_member),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    get_course(supabase, course_id)
    delete_output(supabase, current_user["id"], course_id, output_id)
    return {"ok": True, "id": output_id}
