from __future__ import annotations

from fastapi import Depends, Request

from app.core.auth import Principal, decode_token
from app.core.exceptions import Forbidden, Unauthorized
from app.database.models import User
from app.services.container import Container


def get_container(request: Request) -> Container:
    return request.app.state.container


def get_current_user(request: Request, c: Container = Depends(get_container)) -> Principal:
    """Bearer-token auth. The user row is rechecked on every request (active flag + token version)."""
    header = request.headers.get("Authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise Unauthorized("Sign in required")
    claims = decode_token(token, c.settings.jwt_secret.get_secret_value())
    with c.db.session() as s:
        user = s.get(User, claims["sub"])
        if user is None or not user.is_active or user.token_version != claims["ver"]:
            raise Unauthorized("Session is no longer valid, please sign in again")
        principal = Principal(user.id, user.email, user.role)
    request.state.user_id = principal.id  # for structured logs
    return principal


def require_admin(user: Principal = Depends(get_current_user)) -> Principal:
    if not user.is_admin:
        raise Forbidden("Administrator access required")
    return user
