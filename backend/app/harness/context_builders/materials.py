"""Resolve a course material selection and recover text from unindexed files."""

import logging

from supabase import Client

from app.core.exceptions import AppError
from app.services.artifact_service import (
    filter_accessible_artifact_ids,
    get_all_accessible_artifact_ids,
)
from app.services.course_files import list_artifacts, list_artifacts_by_ids
from app.services.course_scopes import get_scope_set
from app.services.generate_service import _raw_extract
from app.services.retrieval.catalog import get_artifact_ids_by_doc_type

logger = logging.getLogger(__name__)


def _resolve_artifact_ids(
    supabase: Client,
    user_id: str,
    course_id: str,
    scope_set_id: int | None,
    artifact_ids: list[int] | None,
    priority_doc_types: list[str] | None = None,
    fallback_doc_types: list[str] | None = None,
) -> list[int] | None:
    """None requests default routing. An empty list always means no access."""
    if artifact_ids is not None:
        return filter_accessible_artifact_ids(supabase, user_id, artifact_ids, course_id=course_id)
    if scope_set_id is not None:
        scope = get_scope_set(supabase, user_id, scope_set_id, course_id)
        if str(scope.get("course_id")) != course_id:
            raise AppError("资料范围与课程不匹配。")
        if scope.get("is_default") and not scope.get("artifact_ids"):
            return get_all_accessible_artifact_ids(supabase, user_id, course_id)
        return filter_accessible_artifact_ids(
            supabase, user_id, scope.get("artifact_ids") or [], course_id=course_id
        )
    if priority_doc_types:
        # doc_type routing 用于 AI 生成上下文（非直接下载），admin 共享管理的文件
        # 无需走付费解锁过滤，直接按 doc_type 过滤即可
        ids = get_artifact_ids_by_doc_type(supabase, course_id, priority_doc_types)
        if ids:
            return ids
        if fallback_doc_types:
            ids = get_artifact_ids_by_doc_type(supabase, course_id, fallback_doc_types)
            if ids:
                return ids
    return None


def _get_context_from_chunks(
    supabase: Client,
    course_id: str,
    artifact_ids: list[int] | None,
    max_chars: int = 80_000,
) -> tuple[str, list[dict]]:
    from app.services.retrieval.catalog import get_course_chunks

    return get_course_chunks(supabase, course_id, artifact_ids, max_chars)


def _fallback_extract(
    supabase: Client,
    user_id: str,
    course_id: str,
    artifact_ids: list[int] | None,
    max_chars: int = 80_000,
) -> tuple[str, list[dict]]:
    from app.services.artifact_service import download_artifact_bytes

    if artifact_ids == []:
        return "", []
    arts = (
        list_artifacts_by_ids(supabase, user_id, course_id, artifact_ids)
        if artifact_ids
        else list_artifacts(supabase, user_id, course_id)
    )
    arts = [a for a in arts if a.get("status") == "approved"]

    parts: list[str] = []
    sources: list[dict] = []
    total = 0

    for a in arts:
        ft = a.get("file_type", "pdf")
        sp = a.get("storage_path")
        if ft == "url" or not sp:
            continue
        try:
            data = download_artifact_bytes(supabase, sp)
            text = _raw_extract(ft, data)
            if not text.strip():
                continue
            if total + len(text) > max_chars:
                text = text[: max_chars - total]
            parts.append(f"=== {a['file_name']} ===\n{text}")
            sources.append(
                {
                    "artifact_id": a["id"],
                    "file_name": a["file_name"],
                    "storage_url": a.get("storage_url", ""),
                }
            )
            total += len(text)
            if total >= max_chars:
                break
        except Exception as exc:
            logger.warning("text extraction failed for artifact %s: %s", a.get("id"), exc)

    return "\n\n".join(parts), sources


def _get_context(
    supabase: Client,
    user_id: str,
    course_id: str,
    artifact_ids: list[int] | None,
) -> tuple[str, list[dict]]:
    ctx, sources = _get_context_from_chunks(supabase, course_id, artifact_ids)
    if ctx.strip():
        return ctx, sources
    return _fallback_extract(supabase, user_id, course_id, artifact_ids)
