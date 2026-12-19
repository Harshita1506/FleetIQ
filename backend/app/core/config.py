"""Centralized Pydantic settings for FleetIQ Backend."""

from __future__ import annotations

import logging
import os
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parent.parent.parent.parent
logger = logging.getLogger(__name__)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "FleetIQ API"
    APP_VERSION: str = "1.0.0"
    APP_ENV: str = "development"  # development | staging | production

    DATABASE_URL: str = "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq"
    READONLY_DATABASE_URL: str = "postgresql://fleetiq_readonly:fleetiq_readonly_dev_password@localhost:55432/fleetiq"

    DEFAULT_JWT_SECRET_KEY: str = "fleetiq-local-dev-secret-key-replace-in-production-32bytes"
    JWT_SECRET_KEY: str = "fleetiq-local-dev-secret-key-replace-in-production-32bytes"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    CORS_ORIGINS: str = "http://localhost:3410"
    POWERBI_EMBED_URL: str = ""

    LLM_PROVIDER: str = "gemini"  # gemini | openai | mock
    LLM_MODEL: str = "gemini-2.5-flash"
    LLM_REQUEST_TIMEOUT_SECONDS: float = 25.0
    LLM_MAX_RETRIES: int = 1
    GEMINI_API_KEY: str = ""
    OPENAI_API_KEY: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.APP_ENV.lower().strip() in {"production", "prod"}

    @property
    def powerbi_embed_configured(self) -> bool:
        embed_url = (self.POWERBI_EMBED_URL or os.getenv("NEXT_PUBLIC_POWERBI_EMBED_URL", "")).strip()
        return bool(embed_url) and not embed_url.lower().startswith("your-")

    def validate_production_security(self) -> list[str]:
        """Validate JWT secret strength and CORS origin restrictions in production.

        In non-production environments (development/staging), returns any advisory
        findings without raising so local development remains frictionless.
        In production (`APP_ENV=production`), logs warnings and raises `RuntimeError`.
        """
        issues: list[str] = []
        secret = (self.JWT_SECRET_KEY or "").strip()
        lowered = secret.lower()
        if (
            not secret
            or secret == self.DEFAULT_JWT_SECRET_KEY
            or "replace-in-production" in lowered
            or "change-this" in lowered
            or "secret-in-production" in lowered
            or lowered.startswith("your-")
            or len(secret) < 32
        ):
            issues.append(
                "Unsafe JWT_SECRET_KEY in production: must be explicitly set to a strong >= 32 character secret."
            )

        if any(origin == "*" for origin in self.cors_origin_list):
            issues.append(
                "Unsafe CORS_ORIGINS in production: wildcard '*' is not permitted when credentials are enabled."
            )

        if self.is_production and issues:
            for issue in issues:
                logger.warning("Production security validation failed: %s", issue)
            raise RuntimeError(" ".join(issues))

        return issues

    def validate_production_safety(self) -> None:
        """Backward-compatible alias for `validate_production_security()`."""
        self.validate_production_security()

    @property
    def effective_llm_provider(self) -> str:
        prov = self.LLM_PROVIDER.lower().strip()
        if prov == "gemini" and self.GEMINI_API_KEY and not self.GEMINI_API_KEY.startswith("your-"):
            return "gemini"
        if prov == "openai" and self.OPENAI_API_KEY and not self.OPENAI_API_KEY.startswith("your-"):
            return "openai"
        return "mock"


@lru_cache
def get_settings() -> Settings:
    return Settings()
