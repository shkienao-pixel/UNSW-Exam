"""Course-level authorizations and transaction receipts."""

from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.dependencies import get_current_user, get_db
from app.main import create_app


@pytest.fixture
def account():
    api = create_app(get_settings().model_copy(update={"generation_worker_enabled": False}))
    db = MagicMock()
    user = {"id": "student", "is_guest": False}
    api.dependency_overrides[get_db] = lambda: db
    api.dependency_overrides[get_current_user] = lambda: user
    with TestClient(api) as client, patch("app.routers.artifacts.get_course"):
        yield client, db, user


ROUTES = [
    ("/enrollments", {"course_id": "course"}, "enroll_with_credits", 100),
    ("/courses/course/artifacts/1/unlock", {}, "unlock_study_files", 50),
    ("/courses/course/artifacts/unlock-all", {}, "unlock_study_files", 50),
    ("/courses/course/exam/past/2/unlock", {}, "unlock_study_content", 150),
    ("/courses/course/course-content/summary/unlock", {}, "unlock_study_content", 300),
    ("/courses/course/course-content/outline/unlock", {}, "unlock_study_content", 300),
]


@pytest.mark.parametrize("path,body,name,price", ROUTES)
def test_member_purchase_calls_one_atomic_function_with_current_identity(
    account, path, body, name, price
):
    client, db, user = account
    db.rpc.return_value.execute.return_value.data = {
        "ok": False,
        "code": "insufficient",
        "balance": 4,
        "required": price,
    }
    response = client.post(path, json=body)
    assert response.status_code == 402 and response.json()["balance"] == 4
    assert db.rpc.call_count == 1
    function, params = db.rpc.call_args.args
    assert function == name
    assert params["p_cost"] == price and params["p_course_id"] == "course"
    assert params["p_user_id"] == user["id"]
    db.table.assert_not_called()


@pytest.mark.parametrize("path,body,name,price", ROUTES)
def test_demo_never_spends_or_persists(account, path, body, name, price):
    client, db, user = account
    user["is_guest"] = True
    assert client.post(path, json=body).status_code == 403
    db.rpc.assert_not_called()
    db.table.assert_not_called()


def test_removing_someone_elses_file_never_reaches_storage(account):
    client, db, _ = account
    with patch(
        "app.services.course_files.list_artifacts_by_ids",
        return_value=[{"id": 2, "user_id": "other", "storage_path": "path"}],
    ):
        r = client.delete("/courses/course/artifacts/2")
        assert r.status_code == 404
    db.storage.from_.assert_not_called()


def test_locked_links_and_storage_keys_are_not_exposed(account):
    client, db, _ = account
    file = {
        "id": 1,
        "course_id": "course",
        "user_id": "other",
        "file_name": "url",
        "file_hash": "h",
        "file_path": "https://example.test/file",
        "storage_url": "https://example.test/file",
        "storage_path": "path",
        "created_at": "2026-01-01T00:00:00Z",
    }
    with (
        patch("app.routers.artifacts.list_artifacts", return_value=[file]),
        patch("app.routers.artifacts.permitted_ids", return_value=set()),
    ):
        r = client.get("/courses/course/artifacts")
        assert r.status_code == 200
        [row] = r.json()
        assert (
            row["is_locked"]
            and not row["storage_url"]
            and not row["file_path"]
            and not row["storage_path"]
        )
    db.storage.from_.assert_not_called()
