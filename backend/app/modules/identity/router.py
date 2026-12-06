from collections.abc import Mapping
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Request, Response, status

from app.core.config import get_settings
from app.core.permissions import Permission, Role
from app.modules.identity import service
from app.modules.identity.deps import Principal, TenantDB, get_principal, require
from app.modules.identity.schemas import (
    AccessTokenResponse,
    CreateUserRequest,
    LoginRequest,
    LoginResponse,
    MembershipOut,
    MeResponse,
    MeTenant,
    MeUser,
    TenantMemberOut,
    UpdateMembershipRequest,
)

REFRESH_COOKIE = "refresh_token"
COOKIE_PATH = "/api/v1/auth"
CSRF_HEADER_VALUE = "sistema-comercial"

# `router` agrupa todo el módulo y es lo que monta `main`.
router = APIRouter()
auth_router = APIRouter(prefix="/auth", tags=["auth"])
users_router = APIRouter(prefix="/users", tags=["users"])

_ERRORS: dict[type[service.AuthError], tuple[int, str]] = {
    service.InvalidCredentials: (status.HTTP_401_UNAUTHORIZED, "invalid_credentials"),
    service.TooManyAttempts: (status.HTTP_429_TOO_MANY_REQUESTS, "too_many_attempts"),
    service.TenantSuspended: (status.HTTP_403_FORBIDDEN, "tenant_suspended"),
    service.MembershipDisabled: (status.HTTP_403_FORBIDDEN, "membership_disabled"),
    service.NotAMember: (status.HTTP_403_FORBIDDEN, "forbidden"),
    service.InvalidRefresh: (status.HTTP_401_UNAUTHORIZED, "invalid_refresh"),
}


def _mapped_error[E: Exception](errors: Mapping[type[E], tuple[int, str]], exc: E) -> HTTPException:
    """Traduce `exc` con la entrada de su clase o, si no tiene, la de su base más cercana.

    `LookupError` explícito si ninguna clase de su jerarquía está mapeada: es un error de
    programación y debe verse como tal, no como un `StopIteration` dentro de la corrutina.
    """
    for cls in type(exc).__mro__:
        if cls in errors:
            status_code, detail = errors[cls]
            return HTTPException(status_code=status_code, detail=detail)
    raise LookupError(f"sin respuesta HTTP para {type(exc).__qualname__}")


def _http_error(exc: service.AuthError) -> HTTPException:
    return _mapped_error(_ERRORS, exc)


def require_csrf_header(
    x_requested_by: Annotated[str | None, Header()] = None,
) -> None:
    """Las operaciones con cookie exigen un encabezado que un formulario ajeno no puede enviar."""
    if x_requested_by != CSRF_HEADER_VALUE:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="csrf_header_required")


def _set_refresh_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        REFRESH_COOKIE,
        token,
        max_age=settings.refresh_token_days * 24 * 60 * 60,
        path=COOKIE_PATH,
        secure=settings.cookie_secure,
        httponly=True,
        samesite="strict",
    )


@auth_router.post("/login", response_model=LoginResponse)
async def login(body: LoginRequest, request: Request, response: Response) -> LoginResponse:
    try:
        result = await service.login(
            body.email,
            body.password,
            ip=request.client.host if request.client else "unknown",
            tenant_id=body.tenant_id,
            user_agent=request.headers.get("user-agent"),
        )
    except service.AuthError as exc:
        raise _http_error(exc) from None
    memberships = [
        MembershipOut(tenant_id=m.tenant_id, tenant_name=m.tenant_name, role=m.role)
        for m in result.memberships
    ]
    if result.session is None:
        return LoginResponse(access_token=None, expires_in=0, memberships=memberships)
    _set_refresh_cookie(response, result.session.refresh_token)
    return LoginResponse(
        access_token=result.session.access_token,
        expires_in=result.session.expires_in,
        memberships=memberships,
    )


@auth_router.post(
    "/refresh",
    response_model=AccessTokenResponse,
    dependencies=[Depends(require_csrf_header)],
)
async def refresh(
    response: Response,
    refresh_token: Annotated[str | None, Cookie()] = None,
) -> AccessTokenResponse:
    # Un 401 no borra la cookie: en un refresco simultáneo de dos pestañas, la que pierde
    # borraría la cookie nueva que la otra acaba de recibir.
    if not refresh_token:
        raise _http_error(service.InvalidRefresh())
    try:
        issued = await service.rotate_refresh(refresh_token)
    except service.AuthError as exc:
        raise _http_error(exc) from None
    _set_refresh_cookie(response, issued.refresh_token)
    return AccessTokenResponse(access_token=issued.access_token, expires_in=issued.expires_in)


@auth_router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf_header)],
)
async def logout(
    response: Response,
    refresh_token: Annotated[str | None, Cookie()] = None,
) -> None:
    if refresh_token:
        await service.revoke_refresh(refresh_token)
    settings = get_settings()
    response.delete_cookie(
        REFRESH_COOKIE,
        path=COOKIE_PATH,
        secure=settings.cookie_secure,
        httponly=True,
        samesite="strict",
    )


@router.get("/me", response_model=MeResponse, tags=["me"])
async def me(
    principal: Annotated[Principal, Depends(get_principal)], session: TenantDB
) -> MeResponse:
    try:
        email, tenant_name = await service.get_profile(
            session, user_id=principal.user_id, tenant_id=principal.tenant_id
        )
    except service.NotAMember:
        # Igual que `get_principal` cuando el usuario ya no es miembro del comercio del token.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="invalid_token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None
    return MeResponse(
        user=MeUser(id=principal.user_id, email=email),
        tenant=MeTenant(id=principal.tenant_id, name=tenant_name),
        role=principal.role,
        permissions=sorted(principal.permissions),
    )


_USER_ERRORS: dict[type[service.UserManagementError], tuple[int, str]] = {
    service.EmailTaken: (status.HTTP_409_CONFLICT, "email_taken"),
    service.MembershipNotFound: (status.HTTP_404_NOT_FOUND, "membership_not_found"),
    service.LastOwner: (status.HTTP_409_CONFLICT, "last_owner"),
    service.OwnerChangeForbidden: (status.HTTP_403_FORBIDDEN, "forbidden"),
}


def _user_http_error(exc: service.UserManagementError) -> HTTPException:
    return _mapped_error(_USER_ERRORS, exc)


def _member_out(member: service.TenantMember) -> TenantMemberOut:
    return TenantMemberOut.model_validate(member, from_attributes=True)


UserManager = Annotated[Principal, Depends(require(Permission.users_manage))]


@users_router.get("", response_model=list[TenantMemberOut])
async def list_users(principal: UserManager, session: TenantDB) -> list[TenantMemberOut]:
    members = await service.list_tenant_members(session, principal.tenant_id)
    return [_member_out(member) for member in members]


@users_router.post("", response_model=TenantMemberOut, status_code=status.HTTP_201_CREATED)
async def create_user(
    body: CreateUserRequest, principal: UserManager, session: TenantDB
) -> TenantMemberOut:
    try:
        member = await service.create_tenant_user(
            session,
            tenant_id=principal.tenant_id,
            actor_user_id=principal.user_id,
            email=body.email,
            password=body.password,
            role=Role(body.role),
        )
    except service.UserManagementError as exc:
        raise _user_http_error(exc) from None
    return _member_out(member)


@users_router.patch("/{membership_id}", response_model=TenantMemberOut)
async def update_user(
    membership_id: UUID,
    body: UpdateMembershipRequest,
    principal: UserManager,
    session: TenantDB,
) -> TenantMemberOut:
    try:
        member = await service.update_membership(
            session,
            tenant_id=principal.tenant_id,
            actor_user_id=principal.user_id,
            actor_role=principal.role,
            membership_id=membership_id,
            role=Role(body.role) if body.role is not None else None,
            status=body.status,
        )
    except service.UserManagementError as exc:
        raise _user_http_error(exc) from None
    return _member_out(member)


# `include_router` copia las rutas al incluir: va después de declararlas.
router.include_router(auth_router)
router.include_router(users_router)
