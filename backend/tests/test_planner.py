"""Calendar boundaries, blueprint edits and progress visible on a later visit."""

from datetime import UTC, date, datetime
from unittest.mock import MagicMock, patch

import pytest

from app.core.exceptions import AppError
from app.services import planner_service as planner


@pytest.mark.parametrize(
    "zone,day,exam",
    [
        ("Australia/Sydney", "2026-12-23", "2026-12-25"),
        ("Asia/Shanghai", "2026-12-23", "2026-12-25"),
        ("UTC", "2026-12-22", "2026-12-24"),
        ("America/New_York", "2026-12-22", "2026-12-24"),
    ],
)
def test_midnight_does_not_move_the_exam_to_yesterday(zone, day, exam):
    now = datetime(2026, 12, 22, 17, tzinfo=UTC)
    result = planner.calendar_dates("2026-12-24T22:00:00+00:00", zone, now)
    assert result == (date.fromisoformat(day), date.fromisoformat(exam))


def test_compute_each_date_with_its_own_dst_offset():
    # In Sydney the clocks move forward between these two instants.
    now = datetime(2026, 10, 2, 13, 30, tzinfo=UTC)
    assert planner.calendar_dates("2026-10-04T13:30:00Z", "Australia/Sydney", now) == (
        date(2026, 10, 2),
        date(2026, 10, 5),
    )
    assert planner.calendar_dates("2026-10-04", "Australia/Sydney", now)[1] == date(2026, 10, 4)
    with pytest.raises(AppError) as error:
        planner.calendar_dates(None, "Invalid/Zone")
    assert error.value.status_code == 422


def make_plan(exam=date(2026, 10, 4), row=None):
    with (
        patch.object(planner, "get_blueprint", return_value=row),
        patch.object(
            planner,
            "_completion_days",
            return_value={"kp": {"old": None, "1": None}, "paper": {"removed": None}},
        ),
    ):
        return planner.generate_plan(MagicMock(), "user", "course", exam, today=date(2026, 10, 1))


def test_previous_progress_is_reversible_and_retired_tasks_do_not_count():
    points = [{"id": n, "title": f"Task {n}"} for n in range(6)]
    data = make_plan(
        row={"blueprint": {"knowledge_points": points, "papers": [{"id": "p", "title": "Paper"}]}}
    )
    assert data["stats"] == {"total_kp": 6, "done_kp": 1, "total_paper": 1, "done_paper": 0}
    assert data["completed"]["knowledge_points"] == [{"id": "1", "title": "Task 1", "done": True}]
    assert [len(day["knowledge_points"]) for day in data["days"]] == [2, 2, 1]
    assert data["days"][0]["papers"][0]["done"] is False
    assert all("done" not in point for point in points)


def test_blank_no_exam_and_past_exam_states():
    unpublished = make_plan()
    assert (
        not unpublished["blueprint_exists"]
        and unpublished["remaining_days"] == 3
        and not unpublished["days"]
    )
    row = {"blueprint": {"knowledge_points": [None, {"id": "1", "title": "Test"}]}}
    missing = make_plan(None, row)
    assert not missing["days"] and missing["stats"]["done_kp"] == 1
    past = make_plan(date(2026, 9, 30), row)
    assert past["elapsed_days"] == 1 and len(past["days"]) == 1


@pytest.mark.parametrize(
    "blueprint",
    [
        {},
        {"papers": "sample"},
        {"knowledge_points": [{}]},
        {"papers": [{"id": "x", "title": "A"}, {"id": "x", "title": "B"}]},
    ],
)
def test_invalid_plans_do_not_replace_the_current_schedule(blueprint):
    db = MagicMock()
    with pytest.raises(AppError) as error:
        planner.upsert_blueprint(db, "c", blueprint)
    assert error.value.status_code == 422
    db.table.assert_not_called()


def test_today_checks_stay_in_place_until_local_midnight():
    db = MagicMock()
    rows = [
        {"item_type": "kp", "item_id": "old", "updated_at": "2026-12-20T10:30:00Z"},
        {"item_type": "kp", "item_id": "k", "updated_at": "2026-12-22T14:30:00Z"},
        {"item_type": "paper", "item_id": "p", "updated_at": "2026-12-22T17:00:00Z"},
        {"item_type": "paper", "item_id": "retired", "updated_at": "2026-12-22T17:00:00Z"},
    ]
    result = db.table.return_value.select.return_value.eq.return_value.eq.return_value.eq.return_value.execute.return_value
    result.data = rows
    blueprint = {
        "knowledge_points": [{"id": k, "title": k} for k in ("old", "k", "next")],
        "papers": [{"id": "p", "title": "Final"}],
    }

    def visit(today, zone_name="Australia/Sydney", exam=date(2026, 12, 26)):
        with patch.object(planner, "get_blueprint", return_value={"blueprint": blueprint}):
            return planner.generate_plan(
                db, "student", "course", exam, today=today, zone_name=zone_name
            )

    same = visit(date(2026, 12, 23))
    assert same["stats"] == {"done_kp": 2, "total_kp": 3, "done_paper": 1, "total_paper": 1}
    assert [r["id"] for r in same["completed"]["knowledge_points"]] == ["old"]
    assert same["days"][0]["knowledge_points"] == [{"id": "k", "title": "k", "done": True}]
    assert same["days"][0]["papers"][0]["done"]
    assert same["days"][1]["knowledge_points"][0]["id"] == "next"
    for other in [visit(date(2026, 12, 24)), visit(date(2026, 12, 23), "UTC")]:
        assert len(other["completed"]["knowledge_points"]) == 2
        assert other["days"][0]["knowledge_points"][0]["id"] == "next"
        assert len(other["completed"]["papers"]) == 1
    no_date = visit(date(2026, 12, 23), exam=None)
    assert not no_date["days"] and len(no_date["completed"]["papers"]) == 1
    result.data = rows[:1]
    undone = visit(date(2026, 12, 23))
    assert not undone["days"][0]["knowledge_points"][0]["done"]
    assert not undone["days"][0]["papers"][0]["done"]
