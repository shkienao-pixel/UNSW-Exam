"""Image help is billed only after the provider returns a usable result."""

from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Path, UploadFile
from pydantic import BaseModel
from supabase import Client

from app.core.dependencies import get_db, require_member
from app.harness.types import GenerationRequest
from app.services import tutor_images
from app.services.course_service import get_course
from app.services.image_storage import MAX_BYTES

router = APIRouter()


class Explanation(BaseModel):
    question: str
    answer: str


@router.post("/courses/{course_id}/generate/ask-image")
def ask_image(
    course_id: str,
    query_text: Annotated[str, Form()],
    image_file: Annotated[UploadFile, File()],
    scope_set_id: Annotated[int | None, Form(gt=0)] = None,
    context_mode: Annotated[str, Form()] = "all",
    require_context: Annotated[bool, Form()] = False,
    member: dict = Depends(require_member),
    db: Client = Depends(get_db),
) -> dict:
    return _answer_image(
        db,
        image_file,
        GenerationRequest(
            user_id=member["id"],
            course_id=course_id,
            job_type="ask",
            question=query_text.strip(),
            scope_set_id=scope_set_id,
            context_mode=context_mode,
            require_context=require_context,
        ),
    )


@router.post("/courses/{course_id}/generate/ask-image/file/{artifact_id}")
def ask_image_about_file(
    course_id: str,
    artifact_id: Annotated[int, Path(gt=0)],
    query_text: Annotated[str, Form()],
    image_file: Annotated[UploadFile, File()],
    member: dict = Depends(require_member),
    db: Client = Depends(get_db),
) -> dict:
    """Use the submitted image and only the requested accessible material."""
    return _answer_image(
        db,
        image_file,
        GenerationRequest(
            user_id=member["id"],
            course_id=course_id,
            job_type="ask",
            question=query_text.strip(),
            artifact_ids=[artifact_id],
            context_mode="materials",
            require_context=True,
        ),
    )


def _answer_image(db: Client, image_file: UploadFile, request: GenerationRequest) -> dict:
    get_course(db, request.course_id)
    return tutor_images.answer(
        db,
        request.user_id,
        request.question,
        image_file.content_type or "",
        image_file.file.read(MAX_BYTES + 1),
        request=request,
    )


@router.post("/generate/explain-with-image")
def explain_image(
    body: Explanation, member: dict = Depends(require_member), db: Client = Depends(get_db)
) -> dict[str, str]:
    return tutor_images.explain(db, member["id"], body.question, body.answer)
