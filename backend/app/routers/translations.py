"""Shared translation request and provider errors; authorisation stays with the owning route."""

import logging

from pydantic import BaseModel
from supabase import Client

from app.core.exceptions import AppError
from app.services import generate_service

logger = logging.getLogger(__name__)


class TranslateRequest(BaseModel):
    texts: list[str]
    target_lang: str = "en"  # 'en' or 'zh'


def translations(supabase: Client, body: TranslateRequest) -> dict[str, list[str]]:
    try:
        return {
            "translations": generate_service.translate_passages(
                supabase, body.texts, body.target_lang
            )
        }
    except Exception as exc:
        logger.warning("Translation failed (%s)", type(exc).__name__)
        raise AppError("TRANSLATION_UNAVAILABLE", 502) from exc
