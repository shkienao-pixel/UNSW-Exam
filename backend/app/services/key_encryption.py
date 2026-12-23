"""Seal new provider credentials. Legacy cleartext remains readable on upgrade."""

from __future__ import annotations

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings


class CredentialUnavailable(Exception):
    """A stored key cannot be used safely with this configuration."""


def _cipher() -> Fernet:
    secret = get_settings().api_key_encryption_key.strip()
    if not secret:
        raise CredentialUnavailable
    try:
        return Fernet(secret.encode())
    except (TypeError, ValueError):
        raise CredentialUnavailable from None


def encrypt(plaintext: str) -> str:
    return "enc:" + _cipher().encrypt(plaintext.encode()).decode("ascii")


def decrypt(value: str) -> str:
    if not value.startswith("enc:"):
        return value
    try:
        return _cipher().decrypt(value[4:].encode()).decode()
    except (InvalidToken, ValueError):
        raise CredentialUnavailable from None
