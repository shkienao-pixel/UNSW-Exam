"""The HTTP contract, process lifecycle and admin guard don't require live services."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.admin_access import AdminAccess
from app.core.config import get_settings
from app.core.dependencies import get_db
from app.main import create_app
from app.services import generation_worker


def configured(**extra):
    return get_settings().model_copy(
        update={
            "app_env": "production",
            "admin_secret": "local-admin",
            "jwt_secret": "test-only",
            "generation_worker_enabled": True,
            **extra,
        }
    )


def test_factory_owns_and_drains_only_its_workers():
    instance = create_app(configured())
    tasks = [object()]
    with (
        patch.object(generation_worker, "start_generation_worker", return_value=tasks) as start,
        patch.object(generation_worker, "stop_generation_workers", new_callable=AsyncMock) as stop,
    ):
        with TestClient(instance):
            start.assert_called_once_with()
            assert instance.state.generation_worker_tasks is tasks
            assert not stop.called
        stop.assert_awaited_once_with(tasks)
        assert not instance.state.generation_worker_tasks


@pytest.mark.parametrize(
    "changes",
    [
        {"admin_secret": "change-me-in-production"},
        {"admin_secret_extra": "change-me-in-production"},
        {"jwt_secret": ""},
    ],
)
def test_production_settings_checked_before_starting_workers(changes):
    with patch.object(generation_worker, "start_generation_worker") as start:
        with pytest.raises(RuntimeError), TestClient(create_app(configured(**changes))):
            pass
        start.assert_not_called()


def test_liveness_is_safe_and_independent_per_instance():
    first = create_app(configured(generation_worker_enabled=False))
    second = create_app(configured(generation_worker_enabled=False))
    db = MagicMock()
    db.table.side_effect = ValueError("internal database error")
    first.dependency_overrides[get_db] = lambda: db
    second.dependency_overrides[get_db] = lambda: MagicMock()
    with TestClient(first) as client:
        assert client.get("/health").json() == {"status": "ok", "supabase": "error"}
    with TestClient(second) as client:
        assert client.get("/health").json() == {"status": "ok", "supabase": "connected"}


def test_all_admin_domains_share_one_failure_window():
    instance = create_app(configured(generation_worker_enabled=False))
    instance.dependency_overrides[get_db] = lambda: MagicMock()
    paths = [
        "/admin/feedback",
        "/admin/courses",
        "/admin/planner/c",
        "/courses/c/course-content/summary/admin",
    ]
    with TestClient(instance) as client:
        for i in range(10):
            assert client.get(paths[i % len(paths)]).status_code == 403
        blocked = client.get("/admin/courses", headers={"X-Admin-Secret": "local-admin"})
        assert blocked.status_code == 429
        assert int(blocked.headers["retry-after"]) > 0


def test_separate_peers_and_expiry_of_local_rate_window():
    now = 0.0
    access = AdminAccess({"primary", "rotated"}, clock=lambda: now)
    for _ in range(10):
        with pytest.raises(HTTPException) as denied:
            access.verify("first", None)
        assert denied.value.status_code == 403
    access.verify("second", "rotated")
    with pytest.raises(HTTPException) as blocked:
        access.verify("first", "primary")
    assert blocked.value.status_code == 429
    now = 301
    access.verify("first", "primary")
