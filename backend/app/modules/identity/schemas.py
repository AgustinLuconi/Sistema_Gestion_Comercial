from typing import Literal
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.core.permissions import Permission, Role
from app.modules.identity.service import normalize_email

# Roles que la API puede asignar: un `owner` nuevo solo lo crea el operador de la plataforma.
AssignableRole = Literal["admin", "cashier"]
MembershipStatus = Literal["active", "disabled"]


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


class MeUser(BaseModel):
    id: UUID
    email: str


class MeTenant(BaseModel):
    id: UUID
    name: str


class MeResponse(BaseModel):
    user: MeUser
    tenant: MeTenant
    role: Role
    permissions: list[Permission]


class TenantMemberOut(BaseModel):
    membership_id: UUID
    user_id: UUID
    email: str
    role: Role
    status: MembershipStatus


class CreateUserRequest(BaseModel):
    email: EmailStr
    # El tope se valida antes de cualquier hash: una contraseña enorme no debe costar Argon2.
    password: str = Field(min_length=10, max_length=128)
    role: AssignableRole

    @field_validator("email", mode="before")
    @classmethod
    def _normalize_email(cls, value: object) -> object:
        return normalize_email(value) if isinstance(value, str) else value


class UpdateMembershipRequest(BaseModel):
    role: AssignableRole | None = None
    status: MembershipStatus | None = None
