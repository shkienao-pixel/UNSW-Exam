from unittest.mock import MagicMock

from app.routers.review import ProgressBody, save_progress


def save(*updates):
    db = MagicMock()
    result = save_progress(
        ProgressBody(course_id="c", updates=updates),
        current_user={"id": "u"},
        supabase=db,
    )
    assert result == {"ok": True, "updated": len(updates)}
    return [call.args[0] for call in db.table.return_value.upsert.call_args_list]


def test_nullable_fields_can_be_cleared_without_erasing_unset_metadata():
    [[item]] = save(
        {
            "node_id": "a",
            "priority": None,
            "next_review_at": None,
            "estimate_minutes": None,
            "status": None,
            "done": False,
        }
    )
    assert item["user_id"] == "u" and item["course_id"] == "c"
    assert item["done"] is False
    assert item["priority"] is None and item["next_review_at"] is None
    assert item["estimate_minutes"] is None
    assert "last_reviewed_at" not in item and "status" not in item


def test_cascade_groups_only_identical_column_sets():
    batches = save(
        {"node_id": "a", "done": True, "status": "mastered"},
        {"node_id": "b", "done": True},
        {"node_id": "c", "done": True},
    )
    assert len(batches) == 2
    assert [row["node_id"] for row in batches[1]] == ["b", "c"]
    assert all("status" not in row for row in batches[1])


def test_empty_updates_do_not_touch_the_database():
    assert not save()


def test_unconfirmed_settings_writes_are_not_reported_as_success():
    from unittest.mock import MagicMock

    import pytest
    from fastapi import HTTPException

    from app.routers.review import ReviewSettingsBody, save_settings

    db = MagicMock()
    request = ReviewSettingsBody(course_id="demo")
    user = {"id": "student"}
    db.table().upsert().execute().data = []
    fallback = db.table().select().eq().eq().limit().execute
    fallback.return_value.data = [{"course_id": "demo", "user_id": "student"}]
    assert save_settings(request, user, db)["course_id"] == "demo"
    fallback.return_value.data = []
    with pytest.raises(HTTPException) as no_receipt:
        save_settings(request, user, db)
    assert no_receipt.value.status_code == 503
    db.table().upsert().execute.side_effect = RuntimeError("private-database-error")
    with pytest.raises(HTTPException) as unavailable:
        save_settings(request, user, db)
    assert (
        unavailable.value.status_code == 503
        and "private-database-error" not in unavailable.value.detail
    )
