"""Course outputs are private. Re-resolve legacy source links before returning them."""

from __future__ import annotations

import json

from supabase import Client

from app.core.exceptions import NotFoundError
from app.services.artifact_service import (
    filter_accessible_artifact_ids,
)
from app.services.file_links import approved_links

_FIELDS = (
    "id,course_id,output_type,scope_set_id,scope_artifact_ids,model_used,status,content,created_at"
)


def _load(db: Client, user_id: str, course_id: str):
    return db.table("outputs").select(_FIELDS).eq("course_id", course_id).eq("user_id", user_id)


def _links(db: Client, user_id: str, course_id: str, ids: set[int]) -> dict[int, str]:
    if not ids:
        return {}
    unlocked = filter_accessible_artifact_ids(db, user_id, sorted(ids))
    return approved_links(db, course_id, unlocked)


def _remap_sources(db: Client, user_id: str, course_id: str, rows: list[dict]) -> list[dict]:
    result = list(rows)
    quiz_data = {}
    ids = set()
    for i, row in enumerate(rows):
        if row.get("output_type") != "quiz" or not row.get("content"):
            continue
        try:
            parsed = json.loads(row["content"])
        except (ValueError, TypeError):
            # Older plain-text quiz outputs have no structured source fields.
            continue
        if not isinstance(parsed, (list, dict)):
            continue
        sources = parsed.get("sources") if isinstance(parsed, dict) else []
        questions = parsed.get("questions") if isinstance(parsed, dict) else parsed
        references = []
        for items, key, url in [
            (sources, "artifact_id", "storage_url"),
            (questions, "source_artifact_id", "source_url"),
        ]:
            if not isinstance(items, list):
                continue
            for obj in items:
                if not isinstance(obj, dict) or (key not in obj and url not in obj):
                    continue
                aid = obj.get(key)
                if type(aid) is int:
                    ids.add(aid)
                references.append((obj, url, aid if type(aid) is int else None))
        if references:
            quiz_data[i] = (parsed, references)
    links = _links(db, user_id, course_id, ids)
    for i, (data, references) in quiz_data.items():
        for obj, url, aid in references:
            obj[url] = links.get(aid, "")
        result[i] = {**rows[i], "content": json.dumps(data, ensure_ascii=False)}
    return result


def list_outputs(db: Client, user_id: str, course_id: str, output_type: str = "") -> list[dict]:
    query = _load(db, user_id, course_id).order("created_at", desc=True)
    if output_type:
        query = query.eq("output_type", output_type)
    return _remap_sources(db, user_id, course_id, query.execute().data or [])


def get_output(db: Client, user_id: str, course_id: str, output_id: int) -> dict:
    rows = _load(db, user_id, course_id).eq("id", output_id).limit(1).execute().data
    if not rows:
        raise NotFoundError("Output")
    return _remap_sources(db, user_id, course_id, rows)[0]


def delete_output(db: Client, user_id: str, course_id: str, output_id: int) -> None:
    rows = (
        db.table("outputs")
        .delete()
        .eq("id", output_id)
        .eq("course_id", course_id)
        .eq("user_id", user_id)
        .execute()
        .data
    )
    if not rows:
        raise NotFoundError("Output")
