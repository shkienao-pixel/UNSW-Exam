"""Provider secret persistence, rotation and error boundaries. Synthetic keys only."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.dependencies import get_db
from app.main import create_app
from app.services import key_encryption as vault
from app.services import llm_key_service as keys


@pytest.fixture
def api(monkeypatch):
    monkeypatch.setattr(get_settings(), "api_key_encryption_key", Fernet.generate_key().decode())
    cfg = get_settings().model_copy(
        update={
            "admin_secret": "demo-admin",
            "admin_secret_extra": "",
            "generation_worker_enabled": False,
        }
    )
    instance = create_app(cfg)
    db = MagicMock()
    instance.dependency_overrides[get_db] = lambda: db
    keys.invalidate_cache()
    with TestClient(instance, headers={"X-Admin-Secret": "demo-admin"}) as client:
        yield client, db
    keys.invalidate_cache()


def test_unconfigured_or_invalid_encryption_cannot_fall_back_to_writing_plaintext(api, monkeypatch):
    client, db = api
    for value in ("", "not-configured"):
        monkeypatch.setattr(get_settings(), "api_key_encryption_key", value)
        result = client.post(
            "/admin/api-keys", json={"provider": "gemini", "api_key": "local-only"}
        )
        assert result.status_code == 503 and result.json()["detail"] == "KEY_ENCRYPTION_REQUIRED"
        assert "local-only" not in result.text
    db.rpc.assert_not_called()


def test_old_cleartext_rows_still_work_and_bad_ciphertext_never_reaches_a_provider(
    api, monkeypatch
):
    protected = vault.encrypt("example")
    assert protected.startswith("enc:") and vault.decrypt(protected) == "example"
    assert vault.decrypt("legacy") == "legacy"
    monkeypatch.setattr(get_settings(), "api_key_encryption_key", Fernet.generate_key().decode())
    with pytest.raises(vault.CredentialUnavailable):
        vault.decrypt(protected)
    db = api[1]
    db.table().select().eq().eq().order().limit().execute.return_value.data = [
        {"api_key": protected}
    ]
    monkeypatch.setattr(get_settings(), "gemini_api_key", "fallback")
    assert keys.get_api_key("gemini", db) == "fallback"


def test_credential_never_appears_in_api_responses(api):
    client, db = api
    path = "/admin/api-keys"
    sample = "example-credential"
    assert client.get(path, headers={"X-Admin-Secret": "wrong"}).status_code == 403
    malformed = client.post(path, json={"api_key": sample})
    assert malformed.status_code == 422 and sample not in malformed.text
    assert malformed.json()["detail"][0]["loc"] == ["body", "provider"]
    result = client.post(path, json={"api_key": sample, "provider": "gemini", "label": sample})
    assert result.status_code == 400 and sample not in result.text
    db.rpc.return_value.execute.side_effect = RuntimeError(sample)
    failed = client.post(path, json={"api_key": sample, "provider": "openai"})
    assert failed.status_code == 503 and sample not in failed.text
    assert db.rpc.call_args.args[1]["p_value"].startswith("enc:")
    db.table.side_effect = RuntimeError(sample)
    unavailable = client.get(path)
    assert unavailable.status_code == 503 and sample not in unavailable.text


def test_inflight_read_cannot_undo_a_rotation(api):
    db = api[1]

    def rotate(provider, client):
        keys.invalidate_cache(provider)
        return "old"

    with patch.object(keys, "_fetch_from_db", side_effect=rotate):
        assert keys.get_api_key("gemini", db) == "old"
    with patch.object(keys, "_fetch_from_db", return_value="current") as read:
        assert keys.get_api_key("gemini", db) == "current"
        assert keys.get_api_key("gemini", db) == "current"
        read.assert_called_once()
