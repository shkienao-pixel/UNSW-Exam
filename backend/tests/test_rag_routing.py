"""Course material routing, access boundaries and active generation pipelines."""

import json
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException

from app.core.exceptions import AppError
from app.harness.context_builders.default import DefaultContextBuilder
from app.harness.context_builders.materials import _resolve_artifact_ids
from app.harness.factory import make_generation_harness
from app.harness.types import GenerationRequest
from app.routers import course_content
from app.services.retrieval.catalog import get_artifact_ids_by_doc_type

# ── Supabase mock helpers ─────────────────────────────────────────────────────


def _make_sb(rows: list[dict]) -> MagicMock:
    """Mock supabase client whose .table().select()...execute() returns rows."""
    sb = MagicMock()
    exec_mock = MagicMock()
    exec_mock.data = rows
    (
        sb.table.return_value.select.return_value.eq.return_value.eq.return_value.in_.return_value.execute.return_value
    ) = exec_mock
    return sb


# ── get_artifact_ids_by_doc_type ──────────────────────────────────────────────


class TestGetArtifactIdsByDocType:
    def test_returns_ids_for_matching_doc_type(self):
        sb = _make_sb([{"id": 1}, {"id": 2}, {"id": 3}])
        result = get_artifact_ids_by_doc_type(sb, "course-1", ["revision"])
        assert result == [1, 2, 3]

    def test_returns_empty_list_when_no_matches(self):
        sb = _make_sb([])
        result = get_artifact_ids_by_doc_type(sb, "course-1", ["revision"])
        assert result == []

    def test_returns_empty_list_for_empty_doc_types(self):
        sb = _make_sb([])
        result = get_artifact_ids_by_doc_type(sb, "course-1", [])
        assert result == []

    def test_multiple_doc_types_passed(self):
        """Multiple types (e.g. lecture+tutorial) should be passed to .in_()."""
        sb = MagicMock()
        exec_mock = MagicMock()
        exec_mock.data = [{"id": 10}, {"id": 11}]
        chain = sb.table.return_value.select.return_value.eq.return_value.eq.return_value.in_.return_value
        chain.execute.return_value = exec_mock

        result = get_artifact_ids_by_doc_type(sb, "course-2", ["lecture", "tutorial"])
        assert result == [10, 11]
        # .in_ was called with "doc_type" and the list
        sb.table.return_value.select.return_value.eq.return_value.eq.return_value.in_.assert_called_once_with(
            "doc_type", ["lecture", "tutorial"]
        )

    def test_queries_only_approved_status(self):
        """Must filter status=approved to avoid using un-reviewed files."""
        sb = MagicMock()
        exec_mock = MagicMock()
        exec_mock.data = []
        # We capture the .eq calls
        eq_chain = MagicMock()
        eq_chain.eq.return_value = eq_chain
        eq_chain.in_.return_value.execute.return_value = exec_mock
        sb.table.return_value.select.return_value.eq.return_value = eq_chain

        get_artifact_ids_by_doc_type(sb, "course-3", ["revision"])
        # Verify eq was called with "status", "approved"
        eq_calls = [str(c) for c in eq_chain.eq.call_args_list]
        assert any("approved" in c for c in eq_calls)


# ── _resolve_artifact_ids ─────────────────────────────────────────────────────

_PASS_THROUGH = "app.harness.context_builders.materials.filter_accessible_artifact_ids"


class TestResolveArtifactIds:
    """Test resolution priority: explicit > scope_set > doc_type routing > None.

    filter_accessible_artifact_ids is patched to be transparent (return all IDs)
    so these tests focus purely on routing logic, not access control.
    """

    # 1. Explicit artifact_ids always win
    def test_explicit_artifact_ids_returned_directly(self):
        sb = MagicMock()
        with patch(_PASS_THROUGH, side_effect=lambda sb_, uid, ids, *, course_id: ids):
            result = _resolve_artifact_ids(sb, "u1", "c1", None, [1, 2, 3])
        assert result == [1, 2, 3]

    def test_explicit_ids_override_scope_set(self):
        sb = MagicMock()
        with patch(_PASS_THROUGH, side_effect=lambda sb_, uid, ids, *, course_id: ids):
            result = _resolve_artifact_ids(sb, "u1", "c1", scope_set_id=5, artifact_ids=[9])
        assert result == [9]

    def test_explicit_ids_override_doc_type_routing(self):
        sb = MagicMock()
        with patch(_PASS_THROUGH, side_effect=lambda sb_, uid, ids, *, course_id: ids):
            result = _resolve_artifact_ids(
                sb,
                "u1",
                "c1",
                None,
                [7],
                priority_doc_types=["revision"],
            )
        assert result == [7]

    # 2. Scope set resolution
    def test_scope_set_ids_returned_when_no_explicit(self):
        sb = MagicMock()
        with (
            patch(
                "app.harness.context_builders.materials.get_scope_set",
                return_value={"course_id": "c1", "artifact_ids": [10, 11]},
            ),
            patch(_PASS_THROUGH, side_effect=lambda sb_, uid, ids, *, course_id: ids),
        ):
            result = _resolve_artifact_ids(sb, "u1", "c1", scope_set_id=5, artifact_ids=None)
        assert result == [10, 11]

    def test_scope_set_empty_never_selects_every_file(self):
        with patch(
            "app.harness.context_builders.materials.get_scope_set",
            return_value={"course_id": "c1", "artifact_ids": []},
        ):
            sb = MagicMock()
            result = _resolve_artifact_ids(sb, "u1", "c1", scope_set_id=5, artifact_ids=None)
        assert result == []

    # 3. Doc-type priority routing
    def test_priority_doc_type_found_returns_ids(self):
        sb = MagicMock()
        with (
            patch(
                "app.harness.context_builders.materials.get_artifact_ids_by_doc_type",
                return_value=[20, 21],
            ),
            patch(_PASS_THROUGH, side_effect=lambda sb_, uid, ids, *, course_id: ids),
        ):
            result = _resolve_artifact_ids(
                sb,
                "u1",
                "c1",
                None,
                None,
                priority_doc_types=["revision"],
            )
        assert result == [20, 21]

    def test_priority_not_found_fallback_used(self):
        sb = MagicMock()
        call_results = {
            ("revision",): [],
            ("lecture", "tutorial"): [30, 31],
        }

        def fake_get(sb_, course_id, doc_types):
            return call_results.get(tuple(doc_types), [])

        with (
            patch(
                "app.harness.context_builders.materials.get_artifact_ids_by_doc_type",
                side_effect=fake_get,
            ),
            patch(_PASS_THROUGH, side_effect=lambda sb_, uid, ids, *, course_id: ids),
        ):
            result = _resolve_artifact_ids(
                sb,
                "u1",
                "c1",
                None,
                None,
                priority_doc_types=["revision"],
                fallback_doc_types=["lecture", "tutorial"],
            )
        assert result == [30, 31]

    def test_priority_not_found_no_fallback_returns_none(self):
        """When fallback_doc_types=None, return None (full corpus search)."""
        sb = MagicMock()
        with patch(
            "app.harness.context_builders.materials.get_artifact_ids_by_doc_type", return_value=[]
        ):
            result = _resolve_artifact_ids(
                sb,
                "u1",
                "c1",
                None,
                None,
                priority_doc_types=["past_exam"],
                fallback_doc_types=None,
            )
        assert result is None

    def test_both_priority_and_fallback_empty_returns_none(self):
        sb = MagicMock()
        with patch(
            "app.harness.context_builders.materials.get_artifact_ids_by_doc_type", return_value=[]
        ):
            result = _resolve_artifact_ids(
                sb,
                "u1",
                "c1",
                None,
                None,
                priority_doc_types=["revision"],
                fallback_doc_types=["lecture"],
            )
        assert result is None

    def test_no_filters_returns_none_full_corpus(self):
        sb = MagicMock()
        result = _resolve_artifact_ids(sb, "u1", "c1", None, None)
        assert result is None


# ── Per-endpoint routing rules ────────────────────────────────────────────────
MATERIALS = "app.harness.context_builders.materials"
BUILD = "app.harness.context_builders.default"
DRAFT = "app.services.generate_service"
HIT = {
    "artifact_id": 12,
    "file_name": "slides.pdf",
    "storage_url": "private",
    "content": "Bayes theorem",
}


@pytest.mark.parametrize(
    ("kind", "priority", "sample"),
    [
        (
            "quiz",
            ["past_exam"],
            [
                {
                    "question": "Q?",
                    "options": ["A", "B", "C", "D"],
                    "answer": "B",
                    "source_file": "slides.pdf",
                    "source_url": "invented",
                }
            ],
        ),
        ("flashcards", ["lecture"], [{"type": "vocab", "front": "Q", "back": "Answer"}]),
    ],
)
def test_active_generation_retrieves_once_and_never_invents_links(kind, priority, sample):
    db = MagicMock()
    answer = "【English】\nBayes theorem.\n\n【中文】\n贝叶斯定理。"
    if kind == "quiz":
        sample = [
            {**sample[0], "question": f"Question {i}?", "explanation": answer} for i in range(10)
        ]
    else:
        sample = [{**sample[0], "front": f"Card {i}", "back": answer} for i in range(15)]
    request = GenerationRequest("u", "c", kind, job_id="j", claim_id="owner")
    with (
        patch(DRAFT + ".review", side_effect=lambda *args: args[-1]),
        patch(MATERIALS + ".get_artifact_ids_by_doc_type", return_value=[12]) as route,
        patch(BUILD + ".multi_retrieve", return_value=[HIT, HIT]) as search,
        patch(BUILD + ".filter_accessible_artifact_ids", return_value=[]),
        patch(DRAFT + ".study_model", return_value="test"),
        patch(DRAFT + "._chat", return_value=json.dumps(sample)) as chat,
        patch("app.services.job_service.complete_job", return_value={"output_id": 17}) as commit,
    ):
        result = make_generation_harness(kind, "async_job").run_sync(db, request)
    route.assert_called_once_with(db, "c", priority)
    search.assert_called_once()
    assert search.call_args.args[3] == [12]
    chat.assert_called_once()
    assert HIT["content"] in chat.call_args.args[1]
    assert "private" not in result.content and "invented" not in result.content
    assert result.output_id == 17 and result.sources == [
        {**{k: HIT[k] for k in ("file_name", "artifact_id")}, "storage_url": ""}
    ]
    commit.assert_called_once_with(
        db,
        "j",
        "owner",
        "u",
        kind,
        {"model_used": "gpt-5.4", "content": result.content, "artifact_ids": [12]},
    )
    db.table.assert_not_called()


def test_flashcard_lecture_priority_then_tutorial_during_indexing():
    with (
        patch(MATERIALS + ".get_artifact_ids_by_doc_type", side_effect=[[], [5]]) as docs,
        patch(BUILD + ".multi_retrieve", return_value=[]),
        patch(BUILD + "._get_context", return_value=("Extracted text", [])) as fallback,
    ):
        db = MagicMock()
        context = DefaultContextBuilder().build(db, GenerationRequest("u", "c", "flashcards"))
    assert [call.args[-1] for call in docs.call_args_list] == [["lecture"], ["tutorial"]]
    fallback.assert_called_once_with(db, "u", "c", [5])
    assert context.text == "Extracted text"


@pytest.mark.parametrize("kind", ["quiz", "flashcards"])
def test_explicit_access_denied_does_not_search_unrestricted_corpus(kind):
    with (
        patch(_PASS_THROUGH, return_value=[]),
        patch(BUILD + ".multi_retrieve") as search,
        patch(BUILD + ".list_artifacts") as all_files,
    ):
        with pytest.raises(AppError, match="没有可用资料"):
            DefaultContextBuilder().build(
                MagicMock(), GenerationRequest("u", "c", kind, artifact_ids=[29])
            )
        search.assert_not_called()
        all_files.assert_not_called()


def test_cross_course_scope_rejected():
    with patch(
        MATERIALS + ".get_scope_set", return_value={"course_id": "other", "artifact_ids": [1]}
    ):
        with pytest.raises(AppError):
            _resolve_artifact_ids(MagicMock(), "u", "c", 1, None)


def test_missing_paper_text_reports_a_nonbillable_error():
    db = MagicMock()
    with (
        patch(MATERIALS + ".get_artifact_ids_by_doc_type", return_value=[12]),
        patch(BUILD + ".multi_retrieve", return_value=[]),
        patch(BUILD + ".get_course_chunks_sampled", return_value=("", [])) as sample,
        patch("app.services.job_service.complete_job") as commit,
    ):
        with pytest.raises(AppError, match="资料解析"):
            make_generation_harness("quiz", "async_job").run_sync(
                db, GenerationRequest("u", "c", "quiz")
            )
        sample.assert_called_once_with(db, "c", [12], sample_n=15, fetch_limit=200)
        commit.assert_not_called()


@pytest.mark.parametrize("kind", ["quiz", "flashcards"])
@pytest.mark.parametrize(
    "bad", ["[]", "not JSON", '[{"question":"Q","answer":"Z","options":["A","B","C","D"]}]']
)
def test_invalid_results_do_not_charge_or_publish(kind, bad):
    with (
        patch(MATERIALS + ".get_artifact_ids_by_doc_type", return_value=[12]),
        patch(BUILD + ".multi_retrieve", return_value=[{**HIT, "storage_url": ""}]),
        patch(DRAFT + ".study_model", return_value="test"),
        patch(DRAFT + "._chat", return_value=bad),
        patch("app.services.job_service.complete_job") as commit,
    ):
        with pytest.raises(ValueError):
            make_generation_harness(kind, "async_job").run_sync(
                MagicMock(), GenerationRequest("u", "c", kind, job_id="j", claim_id="o")
            )
        commit.assert_not_called()


@pytest.mark.parametrize("kind", ["summary", "outline"])
def test_published_guides_use_persistent_unlocks_and_hide_drafts(kind):
    db, user = MagicMock(), {"id": "u"}
    row = {"content_json": {"units": [1]}, "status": "draft"}
    with (
        patch.object(course_content.svc, "get_content", return_value=row),
        patch.object(course_content.svc, "is_unlocked", return_value=False) as access,
        patch.object(
            course_content.purchases, "unlock_content", return_value={"ok": True}
        ) as purchase,
    ):
        assert course_content.get_content_status("c", kind, user, db)["status"] == "not_published"
        with pytest.raises(HTTPException) as exc:
            course_content.get_content_for_user("c", kind, user, db)
        assert exc.value.status_code == 403
        row["status"] = "published"
        assert course_content.get_content_status("c", kind, user, db) == {
            "status": "locked",
            "credits_required": 300,
        }
        assert course_content.unlock_content("c", kind, user, db) == {"ok": True}
        purchase.assert_called_once_with(db, "u", "c", kind, 300)
        access.return_value = True
        assert course_content.get_content_for_user("c", kind, user, db) == row
        row["status"] = "draft"
        with pytest.raises(HTTPException) as exc:
            course_content.get_content_for_user("c", kind, user, db)
        assert exc.value.status_code == 404
