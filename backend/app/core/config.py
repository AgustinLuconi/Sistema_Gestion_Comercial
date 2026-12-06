from functools import lru_cache
from typing import Literal

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    # Falla cerrado: sin ENVIRONMENT se asume producción (guard del secreto JWT y /docs ocultos).
    environment: Literal["development", "test", "production"] = "production"
    database_url: str
    database_owner_url: str
    database_admin_url: str
    jwt_secret: SecretStr
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    refresh_reuse_grace_seconds: int = 10
    cookie_secure: bool = True
    cors_origins: list[str] = []

    @model_validator(mode="after")
    def _require_strong_jwt_secret(self) -> "Settings":
        if self.environment != "development" and len(self.jwt_secret.get_secret_value()) < 32:
            raise ValueError("JWT_SECRET debe tener al menos 32 caracteres fuera de desarrollo")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
