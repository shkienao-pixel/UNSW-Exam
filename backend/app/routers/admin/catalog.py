"""Administration for catalog."""

from __future__ import annotations

from typing import Any

from fastapi import (
    APIRouter,
    Depends,
)
from supabase import Client

from app.core.admin_access import require_admin
from app.core.dependencies import get_db
from app.models.course import CourseCreate, CourseOut, ExamDateUpdate
from app.services.course_service import create_course, delete_course

router = APIRouter()


@router.get("/courses", response_model=list[CourseOut])
def admin_list_courses(
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> list[dict[str, Any]]:
    """List all courses (admin only, no Bearer token needed)."""
    from app.services.course_service import list_courses

    return list_courses(supabase)


@router.post("/courses", response_model=CourseOut, status_code=201)
def admin_create_course(
    body: CourseCreate,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Create a shared course (admin only)."""
    return create_course(supabase, code=body.code, name=body.name, exam_date=body.exam_date)


@router.patch("/courses/{course_id}/exam-date", response_model=CourseOut)
def admin_set_exam_date(
    course_id: str,
    body: ExamDateUpdate,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Set or clear the exam date for a course (admin only)."""
    from app.services.course_service import set_exam_date

    return set_exam_date(supabase, course_id, body.exam_date)


@router.post("/courses/{course_id}/exam-date", response_model=CourseOut)
def admin_set_exam_date_post(
    course_id: str,
    body: ExamDateUpdate,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """POST alias for exam-date update (works in proxies that block PATCH)."""
    from app.services.course_service import set_exam_date

    return set_exam_date(supabase, course_id, body.exam_date)


@router.delete("/courses/{course_id}", status_code=200)
def admin_delete_course(
    course_id: str,
    _: None = Depends(require_admin),
    supabase: Client = Depends(get_db),
) -> dict[str, Any]:
    """Delete a course and all related data (admin only)."""
    delete_course(supabase, course_id)
    return {"ok": True, "id": course_id}
