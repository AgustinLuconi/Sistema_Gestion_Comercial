from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Request, Response, status

from app.core.config import get_settings
from app.modules.identity import service
from app.modules.identity.schemas import (
    AccessTokenResponse,
    LoginRequest,
    LoginResponse,
    MembershipOut,
)

REFRESH_COOKIE = "refresh_token"
COOKIE_PATH = "/api/v1/auth"
CSRF_HEADER_VALUE = "sistema-comercial"

router = APIRouter(prefix="/auth", tags=["auth"])

_ERRORS: dict[type[service.AuthError], tuple[int, str]] = {
    service.InvalidCredentials: (status.HTTP_401_UNAUTHORIZED, "invalid_credentials"),
    service.TooManyAttempts: (status.HTTP_429_TOO_MANY_REQUESTS, "too_many_attempts"),
    service.TenantSuspended: (status.HTTP_403_FORBIDDEN, "tenant_suspended"),
    service.MembershipDisabled: (status.HTTP_403_FORBIDDEN, "membership_disabled"),
    service.NotAMember: (status.HTTP_403_FORBIDDEN, "forbidden"),
    service.InvalidRefresh: (status.HTTP_401_UNAUTHORIZED, "invalid_refresh"),
}


def _http_error(exc: service.AuthError) -> HTTPException:
    status_code, detail = _ERRORS[type(exc)]
    return HTTPException(status_code=status_code, detail=detail)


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


@router.post("/login", response_model=LoginResponse)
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


@router.post(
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


@router.post(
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
