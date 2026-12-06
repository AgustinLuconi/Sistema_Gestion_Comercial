from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.core.permissions import Role


class LoginRequest(BaseModel):
    # Texto libre: la normalización (strip + minúsculas) la hace el servicio, y un email mal
    # formado responde como uno inexistente (401) en lugar de revelar reglas de validación.
    email: str = Field(min_length=1, max_length=320)
    # El tope se valida antes de cualquier hash: una contraseña enorme no debe costar Argon2.
    password: str = Field(min_length=1, max_length=128)
    tenant_id: UUID | None = None


class MembershipOut(BaseModel):
    tenant_id: UUID
    tenant_name: str
    role: Role


class LoginResponse(BaseModel):
    """`access_token` es `null` cuando hay varias membresías activas y falta elegir comercio."""

    access_token: str | None
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    memberships: list[MembershipOut]


class AccessTokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
