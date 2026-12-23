from functools import lru_cache
from typing import Literal

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Partes de los secretos de ejemplo del repo (docker-compose.yml, CI): no sirven en producción.
_DEV_SECRET_MARKERS = ("dev-only", "change-me", "ci-only")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    # Falla cerrado: sin ENVIRONMENT se asume producción (guard del secreto JWT y /docs ocultos).
    environment: Literal["development", "test", "production"] = "production"
    database_url: str
    # Solo las migraciones usan al dueño de las tablas y solo la CLI del operador (y los tests) usan
    # al rol con BYPASSRLS: la API y el worker no las reciben en producción (ver
    # docker-compose.prod.yml). Se piden con `owner_url()` / `admin_url()`, que fallan claro.
    database_owner_url: str | None = None
    database_admin_url: str | None = None
    jwt_secret: SecretStr
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    refresh_reuse_grace_seconds: int = 10
    cookie_secure: bool = True
    cors_origins: list[str] = []

    @field_validator("database_url", "database_owner_url", "database_admin_url", mode="before")
    @classmethod
    def _psycopg_driver(cls, value: object) -> object:
        """Acepta la URL tal como la copian Neon, Render o Supabase (`postgresql://…` o
        `postgres://…`) y le pone el driver que usa la app (psycopg 3)."""
        if isinstance(value, str):
            for prefix in ("postgresql://", "postgres://"):
                if value.startswith(prefix):
                    return "postgresql+psycopg://" + value[len(prefix) :]
        return value

    @model_validator(mode="after")
    def _require_strong_jwt_secret(self) -> "Settings":
        if self.environment != "development" and len(self.jwt_secret.get_secret_value()) < 32:
            raise ValueError("JWT_SECRET debe tener al menos 32 caracteres fuera de desarrollo")
        return self

    @model_validator(mode="after")
    def _production_safety(self) -> "Settings":
        if self.environment != "production":
            return self
        if not self.cookie_secure:
            raise ValueError(
                "En producción COOKIE_SECURE debe ser true (la cookie viaja solo por HTTPS)"
            )
        secret = self.jwt_secret.get_secret_value().lower()
        if any(marker in secret for marker in _DEV_SECRET_MARKERS):
            raise ValueError("En producción JWT_SECRET no puede ser el valor de desarrollo")
        return self

    def owner_url(self) -> str:
        if not self.database_owner_url:
            raise RuntimeError("Falta DATABASE_OWNER_URL: la necesitan las migraciones (alembic)")
        return self.database_owner_url

    def admin_url(self) -> str:
        if not self.database_admin_url:
            raise RuntimeError(
                "Falta DATABASE_ADMIN_URL: la necesitan la CLI del operador y los tests"
            )
        return self.database_admin_url


@lru_cache
def get_settings() -> Settings:
    return Settings()
