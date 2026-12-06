import hashlib
import secrets
from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID

import jwt
from jwt import InvalidTokenError
from pwdlib import PasswordHash

from app.core.clock import utcnow
from app.core.config import get_settings
from app.core.permissions import Role

__all__ = [
    "AccessClaims",
    "InvalidTokenError",
    "create_access_token",
    "decode_access_token",
    "generate_refresh_token",
    "hash_password",
    "hash_refresh_token",
    "verify_password",
]

_ALGORITHM = "HS256"
_REQUIRED_CLAIMS = ["sub", "tid", "role", "iat", "exp"]
_password_hash = PasswordHash.recommended()


def hash_password(plain: str) -> str:
    return _password_hash.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    return _password_hash.verify(plain, hashed)


@dataclass(frozen=True)
class AccessClaims:
    user_id: UUID
    tenant_id: UUID
    role: Role


def create_access_token(*, user_id: UUID, tenant_id: UUID, role: Role) -> str:
    settings = get_settings()
    now = utcnow()
    payload = {
        "sub": str(user_id),
        "tid": str(tenant_id),
        "role": role.value,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(payload, settings.jwt_secret.get_secret_value(), algorithm=_ALGORITHM)


def decode_access_token(token: str) -> AccessClaims:
    """Valida firma, algoritmo y claims; lanza `InvalidTokenError` ante cualquier fallo."""
    # PyJWT valida tipo y vigencia de `exp` con el reloj real; abajo se repite la vigencia con
    # `utcnow` (reloj único y testeable) como segunda capa.
    payload = jwt.decode(
        token,
        get_settings().jwt_secret.get_secret_value(),
        algorithms=[_ALGORITHM],
        options={"require": _REQUIRED_CLAIMS},
    )
    exp = payload["exp"]
    # Solo se emiten `exp` enteros: se rechaza todo lo demás (bool, float, NaN, str, listas).
    if type(exp) is not int:
        raise InvalidTokenError("Claim exp inválido")
    if exp <= utcnow().timestamp():
        raise InvalidTokenError("Token expirado")
    try:
        return AccessClaims(
            user_id=UUID(payload["sub"]),
            tenant_id=UUID(payload["tid"]),
            role=Role(payload["role"]),
        )
    except (ValueError, TypeError, AttributeError) as exc:
        raise InvalidTokenError("Claims inválidos") from exc


def hash_refresh_token(plain: str) -> str:
    return hashlib.sha256(plain.encode()).hexdigest()


def generate_refresh_token() -> tuple[str, str]:
    plain = secrets.token_urlsafe(32)
    return plain, hash_refresh_token(plain)
