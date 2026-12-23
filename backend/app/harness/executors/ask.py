"""Ask executor: filter excerpts, answer and optionally illustrate."""

from __future__ import annotations

import logging
from typing import Optional

from supabase import Client

from app.core.config import get_settings
from app.harness.types import GenerationRequest, GenerationResult, ResolvedContext
from app.services import generate_service
from app.services.bilingual import TUTOR_ANSWER_RULE
from app.services.llm_key_service import get_api_key
from app.services.study_models import (
    StudyModel,
    study_model,
    tutor_answer,
    tutor_messages,
    uses_deepseek,
)
from app.services.tutor_images import optional_diagram

logger = logging.getLogger(__name__)


class AskExecutor:
    """Use filtered excerpts with optional illustration and text fallback."""

    def execute(
        self,
        db: Client,
        request: GenerationRequest,
        context: ResolvedContext,
    ) -> GenerationResult:
        from app.services.gemini_service import (
            gemini_generate_answer,
            gpt_filter_chunks,
            should_generate_image,
        )

        if uses_deepseek():
            model = study_model(db)
            answer = model.complete(
                messages=tutor_messages(
                    request.question, context.text, request.history, request.course_name
                ),
                fast=True,
                editor=True,
                temperature=0.2,
                max_tokens=8192,
            )
            answer = tutor_answer(model, answer)
            return GenerationResult(
                content=answer,
                model_used=model.name(fast=True, editor=True),
                sources=context.sources if context.text.strip() else [],
                extra={"image_url": None},
            )

        openai_key: str = get_api_key("openai", db) or get_settings().openai_api_key
        gemini_key: Optional[str] = get_api_key("gemini", db)

        filtered_context = context.text
        if context.chunks and openai_key:
            filtered_context = gpt_filter_chunks(request.question, context.chunks, openai_key)
        # ── Stage 2: 生成答案 ────────────────────────────────────────────────
        history = request.history or []
        answer = ""
        model_used = "gpt-5.4"

        if gemini_key:
            answer = gemini_generate_answer(
                request.question, filtered_context, gemini_key, history=history
            )
            if answer:
                model_used = get_settings().gemini_text_model

        if not answer:
            system = (
                "You are a knowledgeable course tutor. "
                "Answer the student's question using the course material excerpts provided. "
                "Be clear and educational. Synthesize information across multiple sources. "
                "Do NOT add a sources section.\n" + TUTOR_ANSWER_RULE
            )
            context_msg = (
                f"Course material:\n\n{filtered_context}\n\n---\n\nQuestion: {request.question}"
                if filtered_context.strip()
                else request.question
            )
            answer = generate_service._chat(system, context_msg, StudyModel("openai", openai_key))
            model_used = "gpt-5.4"

        # ── Stage 3: 可选配图 ────────────────────────────────────────────────
        image_url: Optional[str] = None
        if not answer.strip():
            raise ValueError("No model response")
        if gemini_key and should_generate_image(request.question, answer):
            logger.info("Generating optional visual aid")
            image_url = optional_diagram(
                query=request.question,
                answer=answer,
                gemini_key=gemini_key,
                supabase=db,
                user_id=request.user_id,
            )
            if image_url:
                answer += f"\n\n---\n\n![辅助图解]({image_url})"

        return GenerationResult(
            content=answer,
            model_used=model_used,
            sources=context.sources if filtered_context.strip() else [],
            extra={"image_url": image_url},
        )
