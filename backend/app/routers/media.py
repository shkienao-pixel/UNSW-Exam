"""Resolve a stored image reference without issuing a new purchase."""

from typing import Literal

from fastapi import APIRouter, Depends, Response
from supabase import Client

from app.core.dependencies import get_current_user, get_db
from app.core.exceptions import NotFoundError
from app.services import image_storage
from app.services.exams.images import question_link
from app.services.storage_links import LIFETIME

router = APIRouter()


@router.get("/{kind}/{scope}/{filename}/link")
def renew_image(
    kind: Literal["notes", "answers", "diagrams", "questions"],
    scope: str,
    filename: str,
    response: Response,
    question_id: int | None = None,
    current_user: dict = Depends(get_current_user),
    db: Client = Depends(get_db),
) -> dict:
    """Check personal ownership or the exact exam question before renewing an image."""
    user_id = current_user["id"]
    if kind == "questions":
        url = question_link(db, user_id, question_id, scope, filename)
    elif current_user.get("is_guest") or scope != user_id:
        raise NotFoundError("Image")
    else:
        url = image_storage.personal_link(db, user_id, kind, filename)
    response.headers["Cache-Control"] = "private, no-store"
    return {"url": url, "expires_in": LIFETIME}
