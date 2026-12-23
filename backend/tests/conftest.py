"""Keep test credentials deterministic, even in a configured checkout."""

import os
import socket

import pytest

# Always precede imports of app.main. No operator secrets may be used in unit tests.
os.environ.update(
    SUPABASE_URL="https://test.supabase.co",
    SUPABASE_ANON_KEY="test-anon-key",
    SUPABASE_SERVICE_ROLE_KEY="test-service-key",
    OPENAI_API_KEY="test-openai-key",
    ADMIN_SECRET="test-admin-secret",
    ADMIN_SECRET_EXTRA="",
    GUEST_EMAIL="",
    GUEST_PASSWORD="",
    DEEPSEEK_API_KEY="",
    STUDY_PROVIDER="openai",
    STUDY_EMBEDDINGS="true",
    DEEPSEEK_STUDY_MODEL="deepseek-v4-pro",
    DEEPSEEK_REVIEW_MODEL="",
    DEEPSEEK_FAST_MODEL="deepseek-flash",
    GEMINI_API_KEY="",
    STRIPE_SECRET_KEY="",
    STRIPE_WEBHOOK_SECRET="",
    API_KEY_ENCRYPTION_KEY="",
    JWT_SECRET="",
    APP_ENV="development",
    ANONYMIZED_TELEMETRY="False",
)


@pytest.fixture(autouse=True, scope="session")
def local_only():
    """External services must be stubbed or run on loopback."""
    connect = socket.socket.connect
    resolve = socket.getaddrinfo
    allowed = {"localhost", "127.0.0.1", "::1"}

    def check(host):
        if isinstance(host, bytes):
            host = host.decode("ascii")
        if host not in allowed:
            raise RuntimeError("Unit test attempted a non-local request")

    def local_connect(sock, address):
        if isinstance(address, tuple):
            check(address[0])
        return connect(sock, address)

    def local_resolve(host, *args, **kwargs):
        check(host)
        return resolve(host, *args, **kwargs)

    with pytest.MonkeyPatch.context() as patches:
        patches.setattr(socket.socket, "connect", local_connect)
        patches.setattr(socket, "getaddrinfo", local_resolve)
        yield


@pytest.fixture(autouse=True)
def clean_dependencies(monkeypatch):
    """A route override belongs to its own test, never to the next test."""
    from app.main import app

    monkeypatch.setattr(app, "dependency_overrides", {})
