"""Standalone studio jobs are private and separate from paid course lessons."""

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.dependencies import get_current_user, get_db
from app.main import create_app

ID = str(uuid4())
WRITER = str(uuid4())
PATH = "/studio/jobs/" + ID
HEADERS = {"X-Studio-Writer": WRITER}
STAGE = {"id": ID, "name": "Spatial filtering"}
SCENE = {"id": "one", "stageId": ID, "type": "slide", "content": {"type": "slide", "canvas": {}}}
UPDATE = {"status": "running", "progress": 55, "step": "generating_scenes", "scenes": 1, "total": 3}
READY = {**UPDATE, "status": "succeeded", "lesson": {"stage": STAGE, "scenes": [SCENE]}}


@pytest.fixture
def studio():
    app = create_app(get_settings().model_copy(update={"generation_worker_enabled": False}))
    db = MagicMock()
    user = {"id": "student", "is_guest": False}
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_db] = lambda: db
    table = db.table.return_value
    q = table.select.return_value
    table.update.return_value = q
    for method in ["eq", "limit", "gte", "lte", "in_"]:
        getattr(q, method).return_value = q
    q.execute.return_value.data = []
    with TestClient(app) as client:
        yield client, db, q, user


def test_studio_admission_and_auth(studio):
    c, db, _, u = studio
    result = db.rpc.return_value.execute.return_value
    result.data = {"ok": True, "id": ID, "writer": WRITER, "other": True}
    assert c.post("/studio/jobs").json() == {"id": ID, "writer": WRITER}
    assert db.rpc.call_args.args[0] == "begin_studio_job"
    result.data = {"ok": False, "code": "busy"}
    assert c.post("/studio/jobs").status_code == 429
    u["is_guest"] = True
    assert c.post("/studio/jobs").status_code == 403
    assert c.get(PATH).status_code == 403
    assert c.patch(PATH, json=UPDATE, headers=HEADERS).status_code == 403
    db.table.assert_not_called()


def test_only_owner_and_original_writer_can_advance_or_finish(studio):
    c, db, q, _ = studio
    assert c.patch(PATH, json=UPDATE).status_code == 422
    assert c.patch(PATH, json=UPDATE, headers=HEADERS).status_code == 409
    q.eq.assert_any_call("writer", WRITER)
    q.eq.assert_any_call("user_id", "student")
    q.eq.assert_any_call("id", ID)
    q.in_.assert_called_with("status", ["queued", "running"])
    q.lte.assert_called_once_with("progress", 55)
    q.execute.return_value.data = [{"id": ID}]
    assert c.patch(PATH, json=READY, headers=HEADERS).json() == {"ok": True}
    patch = db.table.return_value.update.call_args.args[0]
    assert patch["lesson"]["stage"] == STAGE
    assert patch["lesson"]["scenes"] == [SCENE]
    assert patch["scenes"] == 1 and patch["progress"] == 100
    assert (
        c.patch(
            PATH, json={**UPDATE, "status": "failed", "message": "private details"}, headers=HEADERS
        ).status_code
        == 200
    )
    assert "private" not in str(db.table.return_value.update.call_args.args[0])


@pytest.mark.parametrize(
    "body",
    [
        {**UPDATE, "progress": 100},
        {**UPDATE, "step": "completed"},
        {**UPDATE, "status": "succeeded"},
        {**READY, "status": "running"},
        {**READY, "lesson": {"stage": STAGE, "scenes": []}},
        {**READY, "lesson": {"stage": STAGE, "scenes": [{**SCENE, "stageId": "other"}]}},
    ],
)
def test_no_early_success_or_cross_stage_content(studio, body):
    c, db, _, _ = studio
    assert c.patch(PATH, json=body, headers=HEADERS).status_code == 422
    db.table.assert_not_called()


def test_stale_jobs_and_private_reads(studio):
    c, db, q, _ = studio
    assert c.get(PATH).status_code == 404
    q.eq.assert_any_call("user_id", "student")
    q.eq.assert_any_call("id", ID)
    assert "writer" not in db.table.return_value.select.call_args.args[0]
    q.execute.return_value.data = [
        {**UPDATE, "updated_at": (datetime.now(timezone.utc) - timedelta(minutes=31)).isoformat()}
    ]
    assert c.get(PATH).json()["status"] == "failed"
    assert c.get(PATH + "/classroom").status_code == 404
    q.execute.return_value.data = [READY]
    assert c.get(PATH + "/classroom").json() == READY["lesson"]
    assert c.get("/studio/jobs/not-an-id").status_code == 422


def test_translation_requires_a_completed_lesson_owned_by_the_member(studio):
    client, _, q, user = studio
    payload = {"texts": ["Gradient"], "target_lang": "zh"}
    with patch(
        "app.services.generate_service.translate_passages", return_value=["梯度"]
    ) as translate:
        assert client.post(PATH + "/translate", json=payload).status_code == 404
        translate.assert_not_called()
        q.execute.return_value.data = [READY]
        assert client.post(PATH + "/translate", json=payload).json() == {"translations": ["梯度"]}
        q.eq.assert_any_call("user_id", "student")
        user["is_guest"] = True
        assert client.post(PATH + "/translate", json=payload).status_code == 403
        assert translate.call_count == 1
