"""HTTP route registry. Prefixes live here, domain modules handle requests."""

from __future__ import annotations

from fastapi import APIRouter

from app.routers import (
    admin,
    artifacts,
    auth,
    classroom,
    content,
    course_content,
    courses,
    credits,
    enrollments,
    exam,
    feedback,
    flashcard_mistakes,
    generate,
    media,
    notes,
    outputs,
    planner,
    review,
    scope_sets,
    studio,
    system,
    visual,
)


def api_router() -> APIRouter:
    router = APIRouter()
    groups = (
        (auth.router, "/auth", "auth"),
        (courses.router, "/courses", "courses"),
        (artifacts.router, "/courses", "artifacts"),
        (scope_sets.router, "/courses", "scope-sets"),
        (outputs.router, "/courses", "outputs"),
        (content.router, "/courses", "content"),
        (generate.router, "/courses", "generate"),
        (visual.router, "", "generate"),
        (admin.router, "/admin", "admin"),
        (review.router, "", "review"),
        (feedback.router, "", "feedback"),
        (credits.router, "/credits", "credits"),
        (credits.admin_router, "/admin", "admin"),
        (course_content.router, "/courses", "course-content"),
        (enrollments.router, "/enrollments", "enrollments"),
        (planner.router, "/courses/{course_id}", "planner"),
        (planner.admin_router, "/admin", "admin"),
        (exam.router, "/courses/{course_id}", "exam"),
        (exam.global_router, "", "exam"),
        (notes.router, "", "notes"),
        (media.router, "/media", "media"),
        (flashcard_mistakes.router, "", "flashcard-mistakes"),
        (classroom.router, "", "classroom"),
        (studio.router, "/studio", "studio"),
        (system.router, "", "system"),
    )
    for group, prefix, tag in groups:
        router.include_router(group, prefix=prefix, tags=[tag])
    return router
