"""Planner routes.

User routes:
- GET  /courses/{course_id}/planner       -> generate_plan
- POST /courses/{course_id}/planner/toggle -> toggle item done/undone

Admin route:
- GET    /admin/planner/{course_id}        -> get blueprint
- PUT    /admin/planner/{course_id}        -> upsert blueprint
- DELETE /admin/planner/{course_id}        -> delete blueprint
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from supabase import Client

from app.core.admin_access import require_manager
from app.core.dependencies import get_current_user, get_db, require_member
from app.services import planner_service

router = APIRouter()
admin_router = APIRouter()


# ── Schemas ───────────────────────────────────────────────────────────────────


class ToggleRequest(BaseModel):
    item_type: str  # 'kp' | 'paper'
    item_id: str
    done: bool


class BlueprintUpsertRequest(BaseModel):
    blueprint: dict


# ── User endpoints ────────────────────────────────────────────────────────────


@router.get("/planner")
def get_plan(
    course_id: str,
    time_zone: str = "UTC",
    current_user: dict = Depends(get_current_user),
    db: Client = Depends(get_db),
) -> dict:
    """Generate the user's exam plan for this course."""
    # Get exam date from course
    resp = db.table("courses").select("exam_date").eq("id", course_id).limit(1).execute()
    today, exam_date = planner_service.calendar_dates(
        resp.data[0].get("exam_date") if resp.data else None, time_zone
    )
    return planner_service.generate_plan(
        supabase=db,
        user_id=current_user["id"],
        course_id=course_id,
        exam_date=exam_date,
        today=today,
        zone_name=time_zone,
    )


@router.post("/planner/toggle")
def toggle_item(
    course_id: str,
    body: ToggleRequest,
    current_user: dict = Depends(require_member),
    db: Client = Depends(get_db),
) -> dict:
    if body.item_type not in ("kp", "paper"):
        raise HTTPException(status_code=422, detail="item_type must be 'kp' or 'paper'")
    planner_service.toggle_item(
        supabase=db,
        user_id=current_user["id"],
        course_id=course_id,
        item_type=body.item_type,
        item_id=body.item_id,
        done=body.done,
    )
    return {"ok": True}


# ── Admin endpoints ───────────────────────────────────────────────────────────


@admin_router.get("/planner/{course_id}")
def admin_get_blueprint(
    course_id: str,
    db: Client = Depends(get_db),
    _: None = Depends(require_manager),
) -> dict:
    bp = planner_service.get_blueprint(db, course_id)
    if bp is None:
        raise HTTPException(status_code=404, detail="Blueprint not found")
    return bp


@admin_router.put("/planner/{course_id}")
def admin_upsert_blueprint(
    course_id: str,
    body: BlueprintUpsertRequest,
    db: Client = Depends(get_db),
    _: None = Depends(require_manager),
) -> dict:
    return planner_service.upsert_blueprint(db, course_id, body.blueprint)


@admin_router.delete("/planner/{course_id}")
def admin_delete_blueprint(
    course_id: str,
    db: Client = Depends(get_db),
    _: None = Depends(require_manager),
) -> dict:
    planner_service.delete_blueprint(db, course_id)
    return {"ok": True}
