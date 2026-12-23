"""Course study plans. Keep the student's schedule stable until the next local day."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from supabase import Client

from app.core.exceptions import AppError


def calendar_dates(
    exam_at: str | None, zone_name: str = "UTC", now: datetime | None = None
) -> tuple[date, date | None]:
    """Use the same calendar as the student's device, including across DST transitions."""
    try:
        zone = ZoneInfo(zone_name)
    except (ValueError, ZoneInfoNotFoundError):
        raise AppError("Unknown time zone", 422) from None
    today = (now or datetime.now(UTC)).astimezone(zone).date()
    if not exam_at:
        return today, None
    try:
        if len(exam_at) == 10:
            return today, date.fromisoformat(exam_at)
        moment = datetime.fromisoformat(exam_at)
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=UTC)
        return today, moment.astimezone(zone).date()
    except (ValueError, TypeError, OverflowError):
        return today, None


def _items(blueprint: dict, field: str, *, strict: bool) -> list[dict]:
    rows = blueprint.get(field, [])
    result = []
    seen = set()
    if not isinstance(rows, list):
        if strict:
            raise AppError(f"{field} must be an array", 422)
        return result
    for row in rows:
        identifier = row.get("id") if isinstance(row, dict) else None
        if (
            type(identifier) not in (str, int)
            or not str(identifier).strip()
            or str(identifier) in seen
            or not isinstance(row.get("title"), str)
            or not row["title"].strip()
            or (row.get("topic") is not None and not isinstance(row["topic"], str))
        ):
            if strict:
                raise AppError(f"{field} requires unique identifiers and valid titles", 422)
            continue
        seen.add(str(identifier))
        result.append({**row, "id": str(identifier)})
    return result


def get_blueprint(supabase: Client, course_id: str) -> dict[str, Any] | None:
    resp = (
        supabase.table("planner_blueprints")
        .select("id, course_id, blueprint, updated_at")
        .eq("course_id", course_id)
        .limit(1)
        .execute()
    )
    return resp.data[0] if resp.data else None


def upsert_blueprint(supabase: Client, course_id: str, blueprint: dict[str, Any]) -> dict[str, Any]:
    if not {"knowledge_points", "papers"}.intersection(blueprint):
        raise AppError("Provide knowledge_points or papers", 422)
    for field in ("knowledge_points", "papers"):
        _items(blueprint, field, strict=True)
    row = (
        supabase.table("planner_blueprints")
        .upsert(
            {
                "course_id": course_id,
                "blueprint": blueprint,
                "updated_at": datetime.now(UTC).isoformat(),
            },
            on_conflict="course_id",
        )
        .execute()
        .data
    )
    if not row:
        raise AppError("Unable to verify the saved study plan", 503)
    return row[0]


def delete_blueprint(supabase: Client, course_id: str) -> None:
    supabase.table("planner_blueprints").delete().eq("course_id", course_id).execute()


# ── Progress CRUD ──────────────────────────────────────────────────────────────


def _completion_days(
    supabase: Client, user_id: str, course_id: str, zone_name: str
) -> dict[str, dict[str, date | None]]:
    """Index checked tasks by type, id and the student's local completion date."""
    resp = (
        supabase.table("planner_progress")
        .select("item_type, item_id, updated_at")
        .eq("user_id", user_id)
        .eq("course_id", course_id)
        .eq("done", True)
        .execute()
    )
    result: dict[str, dict[str, date | None]] = {"kp": {}, "paper": {}}
    for row in resp.data or []:
        t = row["item_type"]
        if t in result:
            result[t][row["item_id"]] = calendar_dates(row.get("updated_at"), zone_name)[1]
    return result


def toggle_item(
    supabase: Client,
    user_id: str,
    course_id: str,
    item_type: str,
    item_id: str,
    done: bool,
) -> None:
    now = datetime.now(UTC).isoformat()
    # Upsert by unique (user_id, course_id, item_type, item_id)
    supabase.table("planner_progress").upsert(
        {
            "user_id": user_id,
            "course_id": course_id,
            "item_type": item_type,
            "item_id": item_id,
            "done": done,
            "updated_at": now,
        },
        on_conflict="user_id,course_id,item_type,item_id",
    ).execute()


# ── Plan generation ────────────────────────────────────────────────────────────


def _distribute(items: list[dict], days: int) -> list[list[dict]]:
    """Balance work across days, putting any extra items on earlier days."""
    if days <= 0:
        return []
    size, remainder = divmod(len(items), days)
    groups = []
    start = 0
    for i in range(days):
        end = start + size + (i < remainder)
        groups.append(items[start:end])
        start = end
    return groups


def generate_plan(
    supabase: Client,
    user_id: str,
    course_id: str,
    exam_date: date | None,
    today: date | None = None,
    zone_name: str = "UTC",
) -> dict[str, Any]:
    today = today or calendar_dates(None, zone_name)[0]
    row = get_blueprint(supabase, course_id)
    raw = (row or {}).get("blueprint")
    blueprint = raw if isinstance(raw, dict) else {}
    progress = (
        _completion_days(supabase, user_id, course_id, zone_name)
        if row
        else {"kp": {}, "paper": {}}
    )
    delta = (exam_date - today).days if exam_date else 0
    remaining = max(1, delta) if exam_date else 0
    total = remaining if row else 0
    stats = {}
    scheduled = {}
    completed = {}
    for kind, field in (("kp", "knowledge_points"), ("paper", "papers")):
        items = _items(blueprint, field, strict=False)
        # Retired blueprint IDs stay in history, but cannot inflate current progress.
        dates = progress[kind]
        previous = []
        scheduled_today = []
        count = 0
        for item in items:
            checked = item["id"] in dates
            count += int(checked)
            entry = {**item, "done": checked}
            # Include today's checks in the original allocation. Refreshing mid-session
            # must neither replace the checked tasks with new work nor double-count them.
            if checked and (not total or dates[item["id"]] != today):
                previous.append(entry)
            else:
                scheduled_today.append(entry)
        stats[f"total_{kind}"] = len(items)
        stats[f"done_{kind}"] = count
        completed[field] = previous
        scheduled[field] = _distribute(scheduled_today, total)
    days = [
        {
            "day_number": i + 1,
            "date": (today + timedelta(days=i)).isoformat(),
            "is_today": i == 0,
            "is_past": False,
            "knowledge_points": scheduled["knowledge_points"][i],
            "papers": scheduled["papers"][i],
        }
        for i in range(total)
    ]
    return {
        "blueprint_exists": bool(row),
        "exam_date": exam_date.isoformat() if exam_date else None,
        "today": today.isoformat(),
        "total_days": total,
        "remaining_days": remaining,
        "elapsed_days": max(0, -delta),
        "stats": stats,
        "days": days,
        "completed": completed,
    }
