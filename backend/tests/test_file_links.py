"""Short-lived material links are independent of credit purchases."""

from unittest.mock import MagicMock

import pytest

from app.core.exceptions import AppError, NotFoundError
from app.services.file_links import (
    LIFETIME,
    answer_sources,
    freshen_artifact_urls,
    permitted_ids,
    read_link,
    signed,
)
from app.services.purchases import unlock_files

OLD = "https://example.invalid/storage/v1/object/sign/bucket/old.pdf?token=old"
NEW = "https://example.invalid/storage/v1/object/sign/bucket/new.pdf?token=fresh"
PUBLIC = "https://books.example.invalid/read/intro"


def client(rows, unlocked=()):
    db = MagicMock()
    files = MagicMock()
    files.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value.data = rows
    files.select.return_value.eq.return_value.eq.return_value.in_.return_value.execute.return_value.data = rows
    access = MagicMock()
    access.select.return_value.eq.return_value.in_.return_value.execute.return_value.data = [
        {"artifact_id": i} for i in unlocked
    ]
    db.table.side_effect = {"artifacts": files, "user_unlocked_files": access}.__getitem__
    return db


def test_links_match_object_keys_even_if_unordered_partial_or_repeated():
    db = MagicMock()
    store = db.storage.from_.return_value
    store.create_signed_urls.return_value = [
        {"path": "other", "signedURL": "unused"},
        {"path": "b", "signedUrl": "b-new"},
        {"path": "bad", "error": "missing", "signedUrl": "invalid"},
        {"path": "a", "signed_url": "a-new"},
    ]
    items = [{"storage_path": p, "storage_url": OLD} for p in ("a", "b", "bad", "a")] + [
        {"is_locked": True, "storage_path": "private", "storage_url": OLD, "file_path": "private"},
        {"storage_url": PUBLIC},
    ]
    result = freshen_artifact_urls(db, items)
    store.create_signed_urls.assert_called_once_with(["a", "b", "bad"], expires_in=3600)
    assert [r["storage_url"] for r in result] == ["a-new", "b-new", None, "a-new", None, PUBLIC]
    assert not result[4]["file_path"] and not result[4]["storage_path"]
    assert items[0]["storage_url"] == OLD


def test_signing_failure_never_returns_a_stale_link_or_reports_a_failed_purchase(monkeypatch):
    db = client(
        [
            {
                "id": 1,
                "file_name": "lecture.pdf",
                "user_id": "alice",
                "storage_path": "a",
                "storage_url": OLD,
            }
        ]
    )
    db.storage.from_.return_value.create_signed_url.side_effect = TimeoutError("local failure")
    with pytest.raises(AppError) as error:
        read_link(db, "alice", "course", 1)
    assert error.value.status_code == 503
    db.rpc.assert_not_called()
    monkeypatch.setattr(
        "app.services.purchases.credit_service.receipt",
        lambda *args: {"ok": True, "already_unlocked": False},
    )
    assert unlock_files(db, "another", "course", 1) == {
        "ok": True,
        "already_unlocked": False,
        "storage_url": None,
    }


@pytest.mark.parametrize(
    "status,allowed", [("pending", True), ("rejected", True), ("approved", False)]
)
def test_cannot_obtain_a_file_with_missing_or_revoked_access(status, allowed):
    db = client(
        [{"id": 3, "user_id": "another", "status": status, "storage_path": "file"}],
        [3] if allowed else [],
    )
    with pytest.raises(NotFoundError):
        read_link(db, "alice", "course", 3)
    db.storage.from_.assert_not_called()
    db.rpc.assert_not_called()


def test_entitlements_fail_closed_and_only_return_requested_approved_files():
    rows = [
        {"id": 1, "user_id": "alice", "status": "pending"},
        {"id": 2, "status": "approved"},
        {"id": 3, "status": "rejected"},
    ]
    db = client(rows, [2, 3, 4])
    assert permitted_ids(db, "alice", rows) == {1, 2}
    db.table("user_unlocked_files").select.side_effect = TimeoutError()
    assert permitted_ids(db, "alice", rows) == {1}


def test_answer_sources_renew_private_urls_preserve_public_and_exclude_other_files():
    db = client([{"id": 1, "storage_path": "file", "storage_url": OLD}])
    storage = db.storage.from_.return_value
    storage.create_signed_url.return_value = {"signedURL": NEW}
    sources = [
        {"artifact_id": i, "storage_url": url} for i, url in [(1, OLD), (2, PUBLIC), (3, OLD)]
    ]
    assert answer_sources(db, "course", [1, 2], sources) == [
        {"artifact_id": 1, "storage_url": NEW},
        sources[1],
    ]
    storage.create_signed_url.assert_called_once_with("file", expires_in=LIFETIME)
    assert signed(NEW) and not signed(PUBLIC) and not signed("https://[invalid")
