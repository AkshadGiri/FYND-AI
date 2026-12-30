from __future__ import annotations

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field

from app.api.deps import get_container, get_current_user
from app.core.auth import MIN_PASSWORD, Principal
from app.database.models import User
from app.services import auth_service
from app.services.container import Container

router = APIRouter(prefix="/api/auth", tags=["auth"])


class SignupIn(BaseModel):
    email: str = Field(max_length=320)
    password: str = Field(max_length=256)
    name: str | None = Field(None, max_length=120)


class LoginIn(BaseModel):
    email: str = Field(max_length=320)
    password: str = Field(max_length=256)


class PasswordIn(BaseModel):
    current_password: str = Field(max_length=256)
    new_password: str = Field(max_length=256)


@router.post("/signup", status_code=status.HTTP_201_CREATED)
def signup(body: SignupIn, c: Container = Depends(get_container)):
    return auth_service.signup(c, body.email, body.password, body.name)


@router.post("/login")
def login(body: LoginIn, c: Container = Depends(get_container)):
    return auth_service.login(c, body.email, body.password)


@router.get("/me")
def me(user: Principal = Depends(get_current_user), c: Container = Depends(get_container)):
    with c.db.session() as s:
        return auth_service.user_out(s.get(User, user.id))


@router.post("/password")
def change_password(body: PasswordIn, user: Principal = Depends(get_current_user), c: Container = Depends(get_container)):
    return auth_service.change_password(c, user.id, body.current_password, body.new_password)


@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
def logout_all(user: Principal = Depends(get_current_user), c: Container = Depends(get_container)):
    auth_service.revoke_sessions(c, user.id)


@router.get("/config")
def auth_config(c: Container = Depends(get_container)):
    """Public: lets the sign-in page know whether registration is open and the password rule."""
    return {"allow_signup": c.settings.allow_signup, "password_min_length": MIN_PASSWORD}
