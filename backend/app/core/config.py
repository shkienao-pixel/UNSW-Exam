"""Global settings loaded from environment variables."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # Supabase
    supabase_url: str
    supabase_anon_key: str
    supabase_service_role_key: str

    # OpenAI
    openai_api_key: str = ""

    # Google Gemini (optional — can also be set via admin panel DB)
    gemini_api_key: str = ""
    gemini_text_model: str = "gemini-3.1-pro-preview"
    gemini_diagram_models: str = "gemini-nano-banana-3,gemini-3.1-flash-image"
    classroom_gemini_model: str = "gemini-3.1-pro-preview"
    classroom_openai_model: str = "gpt-4o"

    # Select one study provider explicitly. Never substitute one provider's key for another.
    study_provider: Literal["openai", "deepseek"] = "openai"
    deepseek_study_model: str = "deepseek-v4-pro"
    deepseek_fast_model: str = "deepseek-flash"
    deepseek_review_model: str = ""
    study_embeddings: bool = True

    # DeepSeek (optional — can also be set via admin panel DB)
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"

    # Data directory (local files: PDFs, ChromaDB)
    data_dir: str = "../data"

    # Storage
    supabase_storage_bucket: str = "artifacts"

    # Admin access for the management console
    admin_secret: str = "change-me-in-production"
    # Optional second admin secret (comma-separated or a single extra value)
    admin_secret_extra: str = ""

    # Fernet key for encrypting LLM API keys at rest (32 url-safe base64 bytes).
    # Generate with: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
    # Needed to save new provider keys. Previously stored cleartext rows remain readable.
    api_key_encryption_key: str = ""

    @property
    def admin_secrets_set(self) -> set[str]:
        """Return all valid admin secrets as a set."""
        secrets = {self.admin_secret} if self.admin_secret else set()
        for s in self.admin_secret_extra.split(","):
            s = s.strip()
            if s:
                secrets.add(s)
        return secrets

    # Supabase JWT secret — used for offline signature verification in fallback auth
    # Same value as SUPABASE_JWT_SECRET in your Supabase project settings
    jwt_secret: str = ""

    # Stripe
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    stripe_publishable_key: str = ""

    # Guest account (server-side only — must NOT be NEXT_PUBLIC_*)
    guest_email: str = ""
    guest_password: str = ""

    # Term enrollment config
    current_term: str = "T1"  # T1 | T2 | T3
    current_year: int = 2026
    enrollment_cost: int = 100  # credits to enroll in one course
    enrollment_max_per_term: int = 4

    # App
    app_env: str = "development"
    frontend_url: str = "https://exammaster.tech"
    cors_origins: str = "http://localhost:3000,http://localhost:8501"
    generation_worker_enabled: bool = True
    generation_worker_poll_interval: float = 0.8
    generation_worker_max_concurrency: int = 4
    generation_job_timeout_seconds: int = 1800
    generation_max_inflight_per_user: int = 3

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def data_path(self) -> Path:
        return Path(self.data_dir).resolve()

    @property
    def chroma_path(self) -> Path:
        return self.data_path / "chroma"

    @property
    def courses_path(self) -> Path:
        return self.data_path / "courses"


_settings: Settings | None = None


def get_settings() -> Settings:
    global _settings
    if _settings is None:
        _settings = Settings()  # type: ignore[call-arg]
    return _settings
