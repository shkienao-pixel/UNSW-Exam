"""Read paths must enforce the same entitlements as mutations."""

import json
from unittest.mock import MagicMock, patch

import pytest

from app.core.exceptions import NotFoundError
from app.harness.context_builders import materials
from app.routers import content, scope_sets
from app.services import course_outputs as outputs
from app.services import course_scopes as scopes


def chain(rows):
    db = MagicMock()
    query = db.table.return_value
    for op in ["select", "delete", "limit", "in_", "eq", "order"]:
        getattr(query, op).return_value = query
    query.execute.return_value.data = rows
    return db, query


def test_guest_does_not_create_scopes_even_when_course_is_empty():
    db, query = chain([])
    with patch.object(scope_sets, "get_course"):
        assert scope_sets.get_scope_sets("c", {"id": "g", "is_guest": True}, db) == []
    query.upsert.assert_not_called()
    query.eq.assert_any_call("user_id", "g")
    query.eq.assert_any_call("course_id", "c")


def test_all_scope_items_are_loaded_in_one_request():
    db, query = chain(
        [
            {"id": i, "is_default": i == 0, "scope_set_items": [{"artifact_id": i}]}
            for i in range(12)
        ]
    )
    rows = scopes.list_scope_sets(db, "u", "c")
    assert [r["artifact_ids"] for r in rows] == [[i] for i in range(12)]
    query.execute.assert_called_once()
    query.upsert.assert_not_called()


def test_default_scope_only_resolves_owned_and_paid_files():
    with (
        patch.object(
            materials,
            "get_scope_set",
            return_value={"is_default": True, "course_id": "c", "artifact_ids": []},
        ),
        patch.object(materials, "get_all_accessible_artifact_ids", return_value=[11]),
    ):
        assert materials._resolve_artifact_ids(MagicMock(), "u", "c", 1, None) == [11]


@pytest.mark.parametrize("operation", [outputs.get_output, outputs.delete_output])
def test_output_query_matches_user_course_and_object(operation):
    db, query = chain([])
    with pytest.raises(NotFoundError):
        operation(db, "u", "c", 11)
    for column, val in [("course_id", "c"), ("user_id", "u"), ("id", 11)]:
        query.eq.assert_any_call(column, val)


def test_legacy_quiz_sources_and_both_shapes_of_questions_are_filtered_together():
    db, query = chain([{"id": 3, "storage_url": "fresh"}])
    questions = [{"source_artifact_id": i, "source_url": "old"} for i in [3, 4, 5]]
    sources = [{"artifact_id": i, "file_name": str(i), "storage_url": "old"} for i in [3, 4, 5]]
    rows = [
        {
            "output_type": "quiz",
            "content": json.dumps({"questions": questions, "sources": sources}),
        },
        {"output_type": "quiz", "content": json.dumps(questions)},
        {"output_type": "flashcards", "content": "unchanged"},
    ]
    with patch.object(outputs, "filter_accessible_artifact_ids", return_value=[3, 5]) as access:
        result = outputs._remap_sources(db, "u", "c", rows)
    access.assert_called_once_with(db, "u", [3, 4, 5])
    query.eq.assert_any_call("course_id", "c")
    query.eq.assert_any_call("status", "approved")
    assert "old" not in str(result)
    doc = json.loads(result[0]["content"])
    assert [s["storage_url"] for s in doc["sources"]] == ["fresh", "", ""]
    for items in [doc["questions"], json.loads(result[1]["content"])]:
        assert [q["source_url"] for q in items] == ["fresh", "", ""]
    assert rows[2] == result[2]
    assert "old" in rows[0]["content"]


def test_raw_content_does_not_download_the_full_approved_corpus_on_an_empty_selection():
    db = MagicMock()
    with (
        patch.object(content, "get_course"),
        patch.object(content, "get_all_accessible_artifact_ids", return_value=[]),
        patch.object(content, "download_artifact_bytes") as download,
    ):
        result = content.get_course_content("c", None, "", {"id": "u"}, db)
        assert result["artifact_count"] == 0
        download.assert_not_called()


def test_paid_files_are_still_bound_by_the_approved_selection():
    from app.services.artifact_service import filter_accessible_artifact_ids

    db, query = chain([])
    query.execute.side_effect = [
        MagicMock(data=[{"id": 1, "user_id": "u"}, {"id": 2, "user_id": "other"}]),
        MagicMock(data=[{"artifact_id": 2}, {"artifact_id": 3}]),
    ]
    assert filter_accessible_artifact_ids(db, "u", [3, 1, 2, 1]) == [1, 2]
    query.eq.assert_any_call("status", "approved")
    query.eq.assert_any_call("user_id", "u")


def test_explicit_sources_are_bound_to_the_selected_course():
    from app.harness.context_builders.materials import _resolve_artifact_ids

    db, query = chain([{"id": 6, "user_id": "u"}])
    assert _resolve_artifact_ids(db, "u", "course", None, [6, 9]) == [6]
    query.eq.assert_any_call("course_id", "course")
    query.eq.assert_any_call("status", "approved")
