"""Provider failures must not change job ownership or double-charge a student."""

import asyncio
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.dependencies import get_current_user, get_db
from app.core.exceptions import AppError, InsufficientCreditsError
from app.main import create_app
from app.services import classroom_service as lessons
from app.services import generation_queue, job_service
from app.services import generation_worker as worker

job_id = str(uuid4())
job = {
    "id": job_id,
    "user_id": "student",
    "course_id": "course",
    "claim_id": "lock",
    "job_type": "classroom",
    "request_payload": {"artifact_ids": [1]},
    "created_at": "2026-01-01T08:00:00+08:00",
    "status": "processing",
}
slide = {
    "id": "s1",
    "type": "slide",
    "title": "Intro",
    "order": 1,
    "content": {"heading": "Unit", "bullets": ["Topic"]},
}


def test_rpc_timeout_never_repeats_an_uncertain_write():
    db = MagicMock()
    db.rpc.return_value.execute.side_effect = TimeoutError
    with pytest.raises(AppError) as exc:
        generation_queue.submit(db, "u", "c", "quiz", {})
    assert exc.value.status_code == 503
    db.table.assert_not_called()
    db.rpc.assert_called_once()


def test_empty_queue_does_not_attempt_a_second_claim():
    db = MagicMock()
    db.rpc.return_value.execute.return_value.data = []
    assert job_service.claim_next_pending_job(db) is None
    db.table.assert_not_called()


@pytest.fixture
def api():
    instance = create_app(get_settings().model_copy(update={"generation_worker_enabled": False}))
    db = MagicMock()
    user = {"id": "student", "is_guest": False}
    instance.dependency_overrides[get_current_user] = lambda: user
    instance.dependency_overrides[get_db] = lambda: db
    with TestClient(instance) as client:
        yield client, db, user


def test_polling_verifies_student_course_and_job_type(api):
    client, db, _ = api
    query = db.table.return_value.select.return_value
    query.eq.return_value = query
    query.limit.return_value.execute.return_value.data = []
    assert client.get(f"/courses/course/jobs/{job_id}").status_code == 404
    query.eq.assert_any_call("id", job_id)
    query.eq.assert_any_call("course_id", "course")
    query.eq.assert_any_call("user_id", "student")
    assert "claim_id" not in db.table.return_value.select.call_args.args[0]
    query.reset_mock()
    query.limit.return_value.execute.return_value.data = [
        {**job, "status": "done", "request_payload": {"classroom_id": "lesson"}}
    ]
    response = client.get(f"/classroom/jobs/{job_id}")
    assert response.status_code == 200
    assert response.json() == {
        "status": "succeeded",
        "message": "生成完成",
        "classroom_id": "lesson",
        "job_id": job_id,
        "error": None,
        "progress": 100,
        "created_at": 1767225600,
    }
    query.eq.assert_any_call("job_type", "classroom")
    query.eq.assert_any_call("user_id", "student")
    assert client.get("/classroom/jobs/old-short").status_code == 404


def test_classroom_enqueue_returns_original_shape_and_rejects_shared_guest(api):
    client, db, user = api
    db.rpc.return_value.execute.return_value.data = {"ok": True, "job_id": job_id}
    data = {"course_id": "course", "artifact_ids": [7, 7, 8]}
    assert client.post("/classroom/generate", json=data).json()["status"] == "queued"
    fn, params = db.rpc.call_args.args
    assert (
        fn == "submit_generation"
        and params["p_job_type"] == "classroom"
        and params["p_request_id"] is None
        and params["p_payload"]["artifact_ids"] == [7, 8]
        and params["p_classroom_price"] == 300
    )
    user["is_guest"] = True
    assert client.post("/classroom/generate", json=data).status_code == 403
    db.rpc.assert_called_once()


def test_lesson_worker_progress_and_commit_include_current_claim():
    db = MagicMock()
    with (
        patch.object(lessons, "_fetch_text", return_value="lesson"),
        patch.object(lessons, "_generate_with_llm", return_value={"scenes": [slide]}),
        patch.object(job_service, "set_progress") as progress,
        patch.object(job_service, "complete_job") as commit,
        patch.object(job_service, "fail_job") as fail,
    ):
        asyncio.run(worker._run_job(db, job, "worker"))
        assert [call.args[-1] for call in progress.call_args_list] == [5, 25, 80]
        assert commit.call_args.args[:5] == (db, job_id, "lock", "student", "classroom")
        assert commit.call_args.args[-1]["scenes"][0]["content"]["heading"] == "Unit"
        fail.assert_not_called()


@pytest.mark.parametrize(
    "invalid", [[], [{"type": "unknown"}], [slide, slide], [{**slide, "content": {"bullets": []}}]]
)
def test_unusable_lessons_take_transactional_refund_path(invalid):
    db = MagicMock()
    with (
        patch.object(lessons, "_fetch_text", return_value="lesson"),
        patch.object(lessons, "_generate_with_llm", return_value={"scenes": invalid}),
        patch.object(job_service, "set_progress"),
        patch.object(job_service, "complete_job") as commit,
        patch.object(job_service, "fail_job") as fail,
    ):
        asyncio.run(worker._run_job(db, job, "worker"))
        commit.assert_not_called()
        fail.assert_called_once()
        assert fail.call_args.args[1]["claim_id"] == "lock"


@pytest.mark.parametrize(
    "failure", [ValueError("private"), InsufficientCreditsError(20, 100), job_service.LostClaim()]
)
def test_factory_failures_and_reclaimed_tasks_do_not_publish_secrets(failure):
    with (
        patch.object(worker, "make_generation_harness", side_effect=failure),
        patch.object(job_service, "fail_job") as fail,
    ):
        asyncio.run(worker._run_job(MagicMock(), {**job, "job_type": "quiz"}, "worker"))
        if isinstance(failure, job_service.LostClaim):
            fail.assert_not_called()
        else:
            fail.assert_called_once()
            assert "private" not in fail.call_args.args[-1]


def test_mock_uses_real_papers_without_an_extra_document_search():
    data = {
        **job,
        "job_type": "exam_mock",
        "request_payload": {"session_id": "session", "num_mcq": 5, "num_short": 1},
    }
    db = MagicMock()
    rows = [{"question_text": "Q"}]
    with (
        patch("app.services.exams.mock.draft_mock_questions", return_value=rows) as draft,
        patch.object(job_service, "complete_job", return_value={"ok": True}) as commit,
        patch.object(job_service, "fail_job") as fail,
    ):
        asyncio.run(worker._run_job(db, data, "worker"))
        draft.assert_called_once_with(db, "course", data["request_payload"])
        assert commit.call_args.args[-1]["questions"] == rows
        fail.assert_not_called()
        # These are progress receipts. No extra document search or unrelated writes.
        assert [call.args for call in db.table.call_args_list] == [("generation_jobs",)] * 2
        db.table.return_value.select.assert_not_called()
        updates = db.table.return_value.update.call_args_list
        assert [call.args[0]["request_payload"] for call in updates] == [
            {**data["request_payload"], "progress": value} for value in (8, 95)
        ]


def test_request_recovery_is_read_only_and_returns_only_owned_identifiers(api):
    client, db, user = api
    key = str(uuid4())
    route = f"/courses/course/job-requests/{key}"
    query = db.table.return_value.select.return_value
    query.eq.return_value = query
    result = query.limit.return_value.execute.return_value
    result.data = []
    assert client.get(route).status_code == 404
    result.data = [
        {
            **job,
            "job_type": "exam_mock",
            "request_payload": {"session_id": "session", "internal": "private"},
        }
    ]
    response = client.get(route)
    assert response.json() == {"job_id": job_id, "job_type": "exam_mock", "session_id": "session"}
    query.eq.assert_any_call("request_id", key)
    query.eq.assert_any_call("user_id", "student")
    query.eq.assert_any_call("course_id", "course")
    user["is_guest"] = True
    assert client.get(route).status_code == 403
    db.rpc.assert_not_called()


@pytest.mark.parametrize(
    ("kind", "route"),
    [
        ("exam_mock", "exam/mock/generate"),
        ("quiz", "generate/quiz"),
        ("flashcards", "generate/flashcards"),
    ],
)
def test_optional_request_key_preserves_http_receipts(api, kind, route):
    client, db, _ = api
    key = str(uuid4())
    db.rpc.return_value.execute.return_value.data = {
        "ok": True,
        "job_id": job_id,
        "session_id": "original",
        "duplicate": True,
    }
    path = "/courses/course/" + route
    with patch("app.routers.generate.get_course"):
        response = client.post(path, json={}, headers={"Idempotency-Key": key})
        assert (
            client.post(path, json={}, headers={"Idempotency-Key": "malformed"}).status_code == 422
        )
    assert response.status_code == 200
    assert response.json() == (
        {"job_id": job_id, "session_id": "original"} if kind == "exam_mock" else {"job_id": job_id}
    )
    assert db.rpc.call_count == 1
    operation, params = db.rpc.call_args.args
    assert operation == "submit_generation"
    assert params["p_request_id"] == key
    assert params["p_job_type"] == kind
    assert params["p_user_id"] == "student"


@pytest.mark.parametrize(
    ("code", "status"),
    [("conflict", 409), ("busy", 429), ("unavailable", 400), ("insufficient", 402)],
)
def test_errors_do_not_retry_or_return_unconfirmed_job_ids(api, code, status):
    client, db, _ = api
    db.rpc.return_value.execute.return_value.data = {
        "ok": False,
        "code": code,
        "required": 300,
        "balance": 0,
    }
    response = client.post(
        "/classroom/generate",
        json={"course_id": "course", "artifact_ids": [1]},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert response.status_code == status
    assert "job_id" not in response.json()
    db.rpc.assert_called_once()
