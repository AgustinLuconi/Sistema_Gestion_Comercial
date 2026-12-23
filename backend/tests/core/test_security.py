import base64
import json
from datetime import timedelta
from typing import Any
from uuid import uuid4

import jwt
import pytest
from pydantic import ValidationError

from app.core import security
from app.core.clock import utcnow
from app.core.config import Settings
from app.core.permissions import Role
from app.core.security import (
    AccessClaims,
    InvalidTokenError,
    create_access_token,
    decode_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)


def test_hash_and_verify() -> None:
    hashed = hash_password("correct horse battery staple")
    assert verify_password("correct horse battery staple", hashed)


def test_wrong_password_fails() -> None:
    assert not verify_password("otra-clave", hash_password("la-clave"))


def test_hash_is_argon2id() -> None:
    assert hash_password("x").startswith("$argon2id$")


def test_access_token_roundtrip() -> None:
    user_id, tenant_id = uuid4(), uuid4()
    token = create_access_token(user_id=user_id, tenant_id=tenant_id, role=Role.admin)
    assert decode_access_token(token) == AccessClaims(
        user_id=user_id, tenant_id=tenant_id, role=Role.admin
    )


def test_expired_token_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    token = create_access_token(user_id=uuid4(), tenant_id=uuid4(), role=Role.owner)
    monkeypatch.setattr(security, "utcnow", lambda: utcnow() + timedelta(minutes=16))
    with pytest.raises(InvalidTokenError):
        decode_access_token(token)


def test_token_valid_just_before_expiry(monkeypatch: pytest.MonkeyPatch) -> None:
    token = create_access_token(user_id=uuid4(), tenant_id=uuid4(), role=Role.owner)
    monkeypatch.setattr(security, "utcnow", lambda: utcnow() + timedelta(minutes=14))
    decode_access_token(token)


def test_tampered_token_rejected() -> None:
    token = create_access_token(user_id=uuid4(), tenant_id=uuid4(), role=Role.cashier)
    header, payload, signature = token.split(".")
    claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    claims["role"] = "owner"
    forged = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
    with pytest.raises(InvalidTokenError):
        decode_access_token(f"{header}.{forged}.{signature}")


def test_wrong_secret_rejected() -> None:
    now = utcnow()
    token = jwt.encode(
        {
            "sub": str(uuid4()),
            "tid": str(uuid4()),
            "role": "owner",
            "iat": now,
            "exp": now + timedelta(minutes=15),
        },
        "x" * 40,
        algorithm="HS256",
    )
    with pytest.raises(InvalidTokenError):
        decode_access_token(token)


def test_alg_none_token_rejected() -> None:
    now = utcnow()
    token = jwt.encode(
        {
            "sub": str(uuid4()),
            "tid": str(uuid4()),
            "role": "owner",
            "iat": now,
            "exp": now + timedelta(minutes=15),
        },
        key=None,  # type: ignore[arg-type]
        algorithm="none",
    )
    with pytest.raises(InvalidTokenError):
        decode_access_token(token)


@pytest.mark.parametrize("missing", ["sub", "tid", "role", "iat", "exp"])
def test_token_with_missing_claim_rejected(missing: str) -> None:
    now = utcnow()
    claims = {
        "sub": str(uuid4()),
        "tid": str(uuid4()),
        "role": "owner",
        "iat": now,
        "exp": now + timedelta(minutes=15),
    }
    del claims[missing]
    token = jwt.encode(claims, security.get_settings().jwt_secret.get_secret_value(), "HS256")
    with pytest.raises(InvalidTokenError):
        decode_access_token(token)


def test_token_with_invalid_role_or_ids_rejected() -> None:
    now = utcnow()
    secret = security.get_settings().jwt_secret.get_secret_value()
    base = {
        "sub": str(uuid4()),
        "tid": str(uuid4()),
        "role": "owner",
        "iat": now,
        "exp": now + timedelta(minutes=15),
    }
    for override in ({"role": "root"}, {"sub": "no-es-uuid"}, {"tid": "no-es-uuid"}):
        token = jwt.encode({**base, **override}, secret, "HS256")
        with pytest.raises(InvalidTokenError):
            decode_access_token(token)


def test_refresh_token_hash_is_stable_and_plain_is_not_stored() -> None:
    plain, hashed = generate_refresh_token()
    assert hash_refresh_token(plain) == hashed
    assert hashed != plain
    assert len(plain) >= 43
    assert len(hashed) == 64
    other_plain, other_hash = generate_refresh_token()
    assert other_plain != plain
    assert other_hash != hashed


def test_short_jwt_secret_rejected_outside_development() -> None:
    kwargs = {
        "database_url": "postgresql+psycopg://a:b@localhost/db",
        "database_owner_url": "postgresql+psycopg://a:b@localhost/db",
        "database_admin_url": "postgresql+psycopg://a:b@localhost/db",
        "jwt_secret": "corto",
    }
    for env in ("test", "production"):
        with pytest.raises(ValidationError):
            Settings(environment=env, **kwargs)  # type: ignore[arg-type]
    Settings(environment="development", **kwargs)  # type: ignore[arg-type]
    Settings(environment="production", cookie_secure=True, **{**kwargs, "jwt_secret": "s" * 32})  # type: ignore[arg-type]


def _token_with_exp(exp: object) -> str:
    secret = security.get_settings().jwt_secret.get_secret_value()
    claims = {
        "sub": str(uuid4()),
        "tid": str(uuid4()),
        "role": "owner",
        "iat": utcnow(),
        "exp": exp,
    }
    return jwt.encode(claims, secret, "HS256")


@pytest.mark.parametrize(
    "exp",
    [
        "9999999999",
        [1],
        float("nan"),
        float("inf"),
        1e30,
        9999999999.5,
        True,
        False,
        None,
    ],
    ids=["str", "list", "nan", "inf", "float-1e30", "float", "true", "false", "null"],
)
def test_malformed_exp_raises_invalid_token_error(exp: object) -> None:
    with pytest.raises(InvalidTokenError):
        decode_access_token(_token_with_exp(exp))


def test_huge_integer_exp_is_accepted_only_with_valid_signature() -> None:
    # Un exp entero enorme pero bien tipado es válido: solo quien tiene el secreto puede firmarlo.
    decode_access_token(_token_with_exp(10**30))


_SETTINGS_KWARGS = {
    "database_url": "postgresql+psycopg://a:b@localhost/db",
    "database_owner_url": "postgresql+psycopg://a:b@localhost/db",
    "database_admin_url": "postgresql+psycopg://a:b@localhost/db",
}


def test_missing_environment_fails_closed_on_short_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ENVIRONMENT", raising=False)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, jwt_secret="corto", **_SETTINGS_KWARGS)  # type: ignore[call-arg,arg-type]


def test_validation_error_does_not_leak_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ENVIRONMENT", raising=False)
    secret = "super-secreto-corto"
    with pytest.raises(ValidationError) as exc_info:
        Settings(_env_file=None, jwt_secret=secret, **_SETTINGS_KWARGS)  # type: ignore[call-arg,arg-type]
    assert secret not in str(exc_info.value)
    assert secret not in repr(exc_info.value)


def _settings(**values: Any) -> Settings:
    return Settings(**{**_SETTINGS_KWARGS, **values})


def test_production_requires_secure_cookie_and_a_real_secret() -> None:
    strong = "s" * 40
    with pytest.raises(ValidationError):
        _settings(environment="production", cookie_secure=False, jwt_secret=strong)
    for dev_secret in (
        "dev-only-secret-change-me-0123456789abcdef",
        "ci-only-fake-jwt-secret-0123456789abcdef",
    ):
        with pytest.raises(ValidationError):
            _settings(environment="production", jwt_secret=dev_secret)
    # En desarrollo y en tests los secretos de ejemplo siguen sirviendo.
    _settings(environment="test", jwt_secret="ci-only-fake-jwt-secret-0123456789abcdef")


def test_api_settings_work_without_owner_and_admin_urls(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DATABASE_OWNER_URL", raising=False)
    monkeypatch.delenv("DATABASE_ADMIN_URL", raising=False)
    values: dict[str, Any] = {
        "environment": "production",
        "database_url": "postgresql+psycopg://a:b@localhost/db",
        "jwt_secret": "s" * 40,
        "cookie_secure": True,
        "_env_file": None,
    }
    settings = Settings(**values)
    with pytest.raises(RuntimeError, match="DATABASE_OWNER_URL"):
        settings.owner_url()
    with pytest.raises(RuntimeError, match="DATABASE_ADMIN_URL"):
        settings.admin_url()


def test_database_urls_copied_from_providers_get_the_psycopg_driver() -> None:
    settings = _settings(
        environment="test",
        jwt_secret="s" * 40,
        database_url="postgresql://sc_app:x@ep-1.us-east-1.aws.neon.tech/neondb?sslmode=require",
        database_owner_url="postgres://sc_owner:x@host/db",
    )
    assert settings.database_url == (
        "postgresql+psycopg://sc_app:x@ep-1.us-east-1.aws.neon.tech/neondb?sslmode=require"
    )
    assert settings.owner_url() == "postgresql+psycopg://sc_owner:x@host/db"
    assert settings.admin_url() == "postgresql+psycopg://a:b@localhost/db"  # ya tenía el driver
