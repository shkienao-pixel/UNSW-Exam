"""Fast direct tutoring by default. Explicit material scopes opt in to retrieval."""

import json
import logging
from collections.abc import Iterator
from uuid import uuid4

from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import InsufficientCreditsError, MissingStudyMaterial
from app.harness.context_builders.default import DefaultContextBuilder
from app.harness.types import GenerationRequest, ResolvedContext
from app.services import credit_service
from app.services.gemini_service import gemini_generate_answer_stream
from app.services.llm_key_service import get_api_key
from app.services.study_models import StudyModel, tutor_answer, tutor_messages, uses_deepseek

logger = logging.getLogger(__name__)


def _event(kind: str, **values) -> str:
    return "data: " + json.dumps({"type": kind, **values}, ensure_ascii=False) + "\n\n"


def stream_answer(db: Client, request: GenerationRequest) -> Iterator[str]:
    user = request.user_id
    price = credit_service.COSTS["gen_ask"]
    ref = str(uuid4())
    charged = False
    try:
        deepseek = uses_deepseek()
        key = get_api_key("deepseek" if deepseek else "gemini", db)
        if not key:
            yield _event("error", message="问答服务暂不可用，请稍后再试。")
            return
        balance = credit_service.get_balance(db, user)
        if balance < price:
            raise InsufficientCreditsError(balance, price)
        context = ResolvedContext([], "", [], [])
        # Preserve the fast path for all existing direct Gemini clients.
        if request.wants_materials:
            yield _event("status", phase="filtering")
            context = DefaultContextBuilder().build(db, request)
        yield _event("status", phase="generating")
        used = get_settings().gemini_text_model
        if deepseek:
            model = StudyModel("deepseek", key)
            used = model.name(fast=True, editor=True)
            tokens = model.stream(
                messages=tutor_messages(
                    request.question, context.text, request.history, request.course_name
                ),
                fast=True,
                editor=True,
                temperature=0.2,
                max_tokens=8192,
            )
        else:
            tokens = gemini_generate_answer_stream(
                request.question,
                context.text,
                key,
                history=request.history or [],
                course_name=request.course_name,
            )
        parts = []
        for token in tokens:
            if not token or (not charged and not token.strip()):
                continue
            if not charged:
                credit_service.change(db, user, -price, "gen_ask", ref, once=True)
                charged = True
            parts.append(token)
            yield _event("token", text=token)
        if not parts:
            raise ValueError("Model returned no tokens")
        answer = "".join(parts)
        if deepseek:
            answer = tutor_answer(model, answer)
        yield _event(
            "done",
            answer=answer,
            sources=context.sources,
            image_url=None,
            model_used=used,
        )
    except MissingStudyMaterial as exc:
        yield _event(
            "error", message="当前范围没有可用资料，请更换范围。未扣积分。", code=exc.detail
        )
    except InsufficientCreditsError as exc:
        yield _event("error", message=exc.detail, code="INSUFFICIENT_CREDITS")
    except Exception as exc:
        logger.warning("Streaming failed request=%s reason=%s", ref, type(exc).__name__)
        if charged:
            try:
                credit_service.change(
                    db, user, price, "refund", ref, note="问答中断退款", once=True
                )
            except Exception:
                logger.error("Unconfirmed refund request=%s", ref)
                yield _event("error", message="回答中断，退款状态待确认，请查看积分明细。")
                return
        yield _event("error", message="未能完成回答，请稍后再试。")
