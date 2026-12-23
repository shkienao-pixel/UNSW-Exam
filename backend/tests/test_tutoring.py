"""Account scoping, source grounding and paid stream cancellation semantics."""

import json
from dataclasses import replace
from unittest.mock import MagicMock, patch

import pytest

from app.harness import streaming
from app.harness.factory import make_generation_harness
from app.harness.types import GenerationRequest
from app.services import gemini_service

BUILD = "app.harness.context_builders.default"
HIT = {
    "artifact_id": 11,
    "file_name": "lesson.pdf",
    "storage_url": "file",
    "content": "Lecture 1: edge detection",
    "chunk_index": 1,
}
REQUEST = GenerationRequest(
    "student", "course", "ask", question="What does the lecture say?", course_name="Vision"
)


def read(request=None):
    if request is None:
        request = replace(REQUEST, context_mode="materials")
    return [
        json.loads(event.removeprefix("data: "))
        for event in streaming.stream_answer(MagicMock(), request)
    ]


@pytest.fixture
def stream():
    with (
        patch.object(streaming, "get_api_key", return_value="test"),
        patch.object(streaming.credit_service, "get_balance", return_value=25) as balance,
        patch.object(streaming.credit_service, "change") as change,
        patch.object(
            streaming, "gemini_generate_answer_stream", return_value=iter(["A", " ", "B"])
        ) as model,
        patch(BUILD + ".get_all_accessible_artifact_ids", return_value=[11]) as access,
        patch(BUILD + ".search_chunks", return_value=[HIT]) as search,
        patch(BUILD + "._fallback_extract", return_value=("raw", [HIT])) as direct,
    ):
        yield balance, change, model, access, search, direct


def test_stream_passes_only_selected_content_and_emits_real_sources(stream):
    _, change, model, _, search, direct = stream
    events = read()
    assert [event["type"] for event in events] == [
        "status",
        "status",
        "token",
        "token",
        "token",
        "done",
    ]
    assert events[-1]["answer"] == "A B"
    assert events[-1]["sources"] == [
        {"artifact_id": 11, "file_name": "lesson.pdf", "storage_url": "file"}
    ]
    assert search.call_args.kwargs["artifact_ids"] == [11]
    direct.assert_not_called()
    assert model.call_args.args[1] == HIT["content"]
    assert model.call_args.kwargs["course_name"] == "Vision"
    change.assert_called_once()
    assert change.call_args.args[1:4] == ("student", -20, "gen_ask")


def test_unindexed_accessible_material_is_extracted_once_and_cited(stream):
    _, _, model, _, search, direct = stream
    search.return_value = []
    assert read()[-1]["sources"] == [HIT]
    assert model.call_args.args[1] == "raw"
    assert direct.call_args.args[3] == [11]


@pytest.mark.parametrize("mode", ["materials", "revision"])
def test_no_access_never_falls_through_to_unrestricted_search(stream, mode):
    _, _, model, access, search, direct = stream
    access.return_value = []
    request = GenerationRequest("u", "c", "ask", context_mode=mode, question="Explain")
    with patch(BUILD + ".get_artifact_ids_by_doc_type", return_value=[]):
        assert read(request)[-1]["sources"] == []
    assert not model.call_args.args[1]
    search.assert_not_called()
    direct.assert_not_called()


def test_balance_check_and_empty_tokens_are_free(stream):
    balance, change, model, *_ = stream
    balance.return_value = 10
    assert read()[-1]["code"] == "INSUFFICIENT_CREDITS"
    model.assert_not_called()
    balance.return_value = 20
    model.return_value = iter(["", " "])
    assert read()[-1]["type"] == "error"
    change.assert_not_called()


def test_failed_stream_is_refunded_with_same_reference_and_no_provider_details(stream):
    _, change, model, *_ = stream

    def partial():
        yield "partial"
        raise RuntimeError("private_key")

    model.return_value = partial()
    events = read()
    assert events[-1]["type"] == "error"
    assert "private_key" not in str(events)
    assert [call.args[2:4] for call in change.call_args_list] == [(-20, "gen_ask"), (20, "refund")]
    a, b = change.call_args_list
    assert a.args[4] == b.args[4] and a.kwargs["once"] and b.kwargs["once"]


def test_unconfigured_provider_does_not_spend(stream):
    _, change, model, *_ = stream
    with patch.object(streaming, "get_api_key", return_value=None):
        assert read()[0]["type"] == "error"
    change.assert_not_called()
    model.assert_not_called()


def test_synchronous_answer_includes_fallback_sources_and_no_empty_charge(stream):
    _, _, _, _, search, direct = stream
    search.return_value = []
    service = make_generation_harness("ask")
    with (
        patch("app.harness.executors.ask.get_api_key", return_value="test"),
        patch.object(gemini_service, "gemini_generate_answer", return_value="reply") as gemini,
        patch.object(gemini_service, "should_generate_image", return_value=False),
        patch("app.services.generate_service._chat", return_value="") as fallback,
        patch.object(streaming.credit_service, "spend") as spend,
    ):
        response = service.run_sync(MagicMock(), REQUEST)
        assert response.sources == [HIT]
        direct.assert_called_once()
        assert gemini.call_args.args[1] == "raw"
        gemini.return_value = ""
        with pytest.raises(ValueError):
            service.run_sync(MagicMock(), REQUEST)
        instruction = fallback.call_args.args[0]
        assert "【English】" in instruction and "【中文】" in instruction
        spend.assert_called_once()


def test_gemini_network_failure_reaches_stream_compensation():
    with patch("google.genai.Client") as client:
        client.return_value.models.generate_content_stream.side_effect = RuntimeError("network")
        with pytest.raises(RuntimeError, match="network"):
            list(gemini_service.gemini_generate_answer_stream("question", "text", "test"))


def test_default_stream_retains_direct_gemini_with_course_and_history(stream):
    _, change, model, access, search, direct = stream
    history = [
        {"role": "user", "content": "question1"},
        {"role": "assistant", "content": "answer1"},
    ]
    events = read(replace(REQUEST, history=history))
    assert events[0] == {"type": "status", "phase": "generating"}
    assert not events[-1]["sources"]
    model.assert_called_once_with(
        REQUEST.question, "", "test", history=history, course_name="Vision"
    )
    access.assert_not_called()
    search.assert_not_called()
    direct.assert_not_called()
    change.assert_called_once()


@pytest.mark.parametrize("mode", ["revision", "materials"])
def test_required_empty_source_fails_before_the_first_token(stream, mode):
    _, change, model, access, search, direct = stream
    access.return_value = []
    with patch(BUILD + ".get_artifact_ids_by_doc_type", return_value=[]):
        events = read(replace(REQUEST, require_context=True, context_mode=mode))
    assert [item["type"] for item in events] == ["status", "error"]
    assert events[-1]["code"] == "NO_STUDY_MATERIAL"
    model.assert_not_called()
    search.assert_not_called()
    direct.assert_not_called()
    change.assert_not_called()


def test_ask_from_preview_uses_only_the_named_file_and_checks_permission(stream):
    _, change, model, other_files, search, _ = stream
    other = {**HIT, "artifact_id": 12, "content": "Different selection."}
    search.return_value = [other, HIT]
    with patch(BUILD + ".filter_accessible_artifact_ids", return_value=[11]) as access:
        result = read(replace(REQUEST, artifact_ids=[11]))
    assert access.call_args.args[1:] == ("student", [11])
    assert access.call_args.kwargs["course_id"] == "course"
    assert result[-1]["type"] == "done"
    assert [s["artifact_id"] for s in result[-1]["sources"]] == [11]
    other_files.assert_not_called()
    assert model.call_args.args[1] == HIT["content"]
    change.assert_called_once()


@pytest.mark.parametrize("allowed", [[], [20], [11, 20]])
def test_unavailable_or_changed_file_is_not_replaced_with_any_other_source(stream, allowed):
    _, change, model, other_files, search, direct = stream
    with patch(BUILD + ".filter_accessible_artifact_ids", return_value=allowed):
        result = read(replace(REQUEST, artifact_ids=[11]))
    assert result[-1]["code"] == "NO_STUDY_MATERIAL"
    for helper in (change, model, other_files, search, direct):
        helper.assert_not_called()


def test_one_file_with_no_text_never_becomes_a_paid_general_question(stream):
    _, change, model, other_files, search, direct = stream
    search.return_value = []
    direct.return_value = ("", [])
    with patch(BUILD + ".filter_accessible_artifact_ids", return_value=[11]):
        result = read(replace(REQUEST, artifact_ids=[11]))
    assert direct.call_args.args[3] == [11]
    assert result[-1]["code"] == "NO_STUDY_MATERIAL"
    for helper in (change, model, other_files):
        helper.assert_not_called()
