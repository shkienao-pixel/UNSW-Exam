"""One material-selection and retrieval pass for each generation request."""

from __future__ import annotations

from supabase import Client

from app.core.exceptions import AppError, MissingStudyMaterial
from app.harness.context_builders.materials import (
    _fallback_extract,
    _get_context,
    _resolve_artifact_ids,
)
from app.harness.types import GenerationRequest, ResolvedContext
from app.services.artifact_service import (
    filter_accessible_artifact_ids,
    get_all_accessible_artifact_ids,
)
from app.services.course_files import list_artifacts
from app.services.file_links import answer_sources, signed
from app.services.retrieval import multi_retrieve, search_chunks
from app.services.retrieval.catalog import (
    get_artifact_ids_by_doc_type,
    get_course_chunks_sampled,
)
from app.services.retrieval.multi_retriever import FLASHCARD_CONFIG, QUIZ_CONFIG


def _summarize_hits(hits: list[dict]) -> tuple[str, list[dict]]:
    sources = {}
    parts = []
    for hit in hits:
        if not (text := hit.get("content", "").strip()):
            continue
        aid = hit["artifact_id"]
        sources.setdefault(
            aid,
            {
                "artifact_id": aid,
                "file_name": hit.get("file_name") or "",
                "storage_url": hit.get("storage_url") or "",
            },
        )
        parts.append(text)
    return "\n\n".join(parts), list(sources.values())


def _ask(db: Client, request: GenerationRequest) -> ResolvedContext:
    uid, cid = request.user_id, request.course_id
    if request.artifact_ids is not None:
        ids = filter_accessible_artifact_ids(db, uid, request.artifact_ids, course_id=cid)
        # Explicit file questions cannot broaden their retrieval scope.
        if len(ids) != 1 or ids != request.artifact_ids:
            raise MissingStudyMaterial()
    elif request.scope_set_id is not None:
        ids = _resolve_artifact_ids(db, uid, cid, request.scope_set_id, None) or []
    elif request.context_mode == "revision":
        ids = filter_accessible_artifact_ids(
            db, uid, get_artifact_ids_by_doc_type(db, cid, ["revision"])
        )
    else:
        ids = get_all_accessible_artifact_ids(db, uid, cid)
    # Keep legacy optional scopes, but never broaden an empty scope to the entire course.
    if not ids:
        return ResolvedContext([], "", [], [])
    hits = search_chunks(db, cid, request.question, top_k=8, artifact_ids=ids)
    hits = [hit for hit in hits if hit.get("artifact_id") in ids]
    text, sources = _summarize_hits(hits)
    if not text:
        text, sources = _fallback_extract(db, uid, cid, ids, max_chars=60_000)
    return ResolvedContext(ids, text, answer_sources(db, cid, ids, sources), hits)


def _study(db: Client, request: GenerationRequest) -> ResolvedContext:
    uid, cid = request.user_id, request.course_id
    quiz = request.job_type == "quiz"
    ids = _resolve_artifact_ids(
        db,
        uid,
        cid,
        request.scope_set_id,
        request.artifact_ids,
        priority_doc_types=["past_exam"] if quiz else ["lecture"],
        fallback_doc_types=None if quiz else ["tutorial"],
    )
    # Automatic routing may use the approved course corpus. Only a paid or owned
    # source can be downloaded, even if a file contributes to a generated quiz.
    if ids is None:
        ids = [a["id"] for a in list_artifacts(db, uid, cid)]
    if not ids:
        raise AppError("当前范围没有可用资料。")
    hits = multi_retrieve(db, cid, QUIZ_CONFIG if quiz else FLASHCARD_CONFIG, ids)
    text, sources = _summarize_hits(hits)
    if not text:
        if quiz:
            text, sources = get_course_chunks_sampled(db, cid, ids, sample_n=15, fetch_limit=200)
            if not text.strip() and (
                request.artifact_ids is not None or request.scope_set_id is not None
            ):
                # Use only the already-authorized selection, even before its first index completes.
                text, sources = _fallback_extract(db, uid, cid, ids)
        else:
            text, sources = _get_context(db, uid, cid, ids)
    if not text.strip():
        raise AppError("暂时没有可用内容，请等资料解析完成。")
    linked = [s["artifact_id"] for s in sources if s.get("storage_url")]
    if linked:
        accessible = set(filter_accessible_artifact_ids(db, uid, linked))
        sources = [
            {
                **s,
                "storage_url": s.get("storage_url", "")
                if s["artifact_id"] in accessible and not signed(s.get("storage_url"))
                else "",
            }
            for s in sources
        ]
    # A private file can be reopened through an authorization check without persisting its signed URL.
    if request.artifact_ids is not None or request.scope_set_id is not None:
        sources = [
            {**source, "renew": True}
            if not source.get("storage_url") and source["artifact_id"] in ids
            else source
            for source in sources
        ]
    return ResolvedContext(ids, text, sources, hits)


class DefaultContextBuilder:
    def build(self, db: Client, request: GenerationRequest) -> ResolvedContext:
        if request.job_type == "ask":
            context = _ask(db, request)
            if (
                request.require_context or request.artifact_ids is not None
            ) and not context.text.strip():
                raise MissingStudyMaterial()
            return context
        if request.job_type == "exam_mock":
            # The mock generator reads structured paper questions, not document chunks.
            return ResolvedContext([], "", [], [])
        if request.job_type in ("quiz", "flashcards"):
            return _study(db, request)
        raise ValueError("Unsupported generation type")
