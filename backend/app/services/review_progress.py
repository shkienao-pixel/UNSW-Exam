"""Persist partial progress updates without clobbering adjacent fields."""

from collections import defaultdict
from datetime import datetime, timezone
from typing import Any

from supabase import Client


def save_updates(
    db: Client,
    user_id: str,
    course_id: str,
    updates: list[dict[str, Any]],
) -> int:
    """Explicit null clears nullable fields. Missing fields are not changes.

    PostgREST combines the column sets of rows in a bulk upsert. Group by
    shape so that marking a parent done doesn't clear its review settings.
    """
    batches: dict[frozenset[str], list[dict[str, Any]]] = defaultdict(list)
    now = datetime.now(timezone.utc).isoformat()
    for item in updates:
        row = {k: v for k, v in item.items() if v is not None or k not in {"done", "status"}}
        row.update(user_id=user_id, course_id=course_id, updated_at=now)
        batches[frozenset(row)].append(row)
    for rows in batches.values():
        db.table("course_review_nodes").upsert(
            rows, on_conflict="user_id,course_id,node_id"
        ).execute()
    return len(updates)
