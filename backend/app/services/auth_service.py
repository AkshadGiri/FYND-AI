"""Account lifecycle: sign-up, sign-in, admin bootstrap."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import func, select

from app.core.auth import DUMMY_HASH, create_token, hash_password, normalise_email, validate_credentials, verify_password
from app.core.exceptions import Conflict, Forbidden, RateLimited, Unauthorized, ValidationFailed
from app.core.logging import get_logger
from app.database.models import User
from app.services.container import Container

log = get_logger(__name__)


def _token(c: Container, user: User) -> str:
    s = c.settings
    return create_token(user.id, user.role, user.token_version, s.jwt_secret.get_secret_value(), s.jwt_expiry_minutes)


def user_out(u: User) -> dict:
    return {"id": u.id, "email": u.email, "name": u.name, "role": u.role, "is_active": u.is_active,
            "created_at": u.created_at, "last_login_at": u.last_login_at}


def signup(c: Container, email: str, password: str, name: str | None) -> dict:
    if not c.settings.allow_signup:
        raise Forbidden("Sign-up is disabled on this deployment")
    email = validate_credentials(email, password)
    with c.db.session() as s:
        if s.scalar(select(User.id).where(func.lower(User.email) == email)):
            raise Conflict("An account with this email already exists")
        user = User(email=email, name=(name or "").strip()[:120] or None, password_hash=hash_password(password),
                    role="user", last_login_at=datetime.now(timezone.utc))
        s.add(user)
        s.flush()
        log.info("user signed up", extra={"user_id": user.id})
        return {"token": _token(c, user), "user": user_out(user)}


def login(c: Container, email: str, password: str) -> dict:
    email = email.strip().lower()
    # counted before the password check, so parallel guesses can't slip through; success clears it
    if c.settings.rate_limit_enabled and not c.login_limiter.allow(email):
        wait = c.login_limiter.retry_after(email)
        raise RateLimited(f"Too many failed sign-in attempts for this email. Try again in {-(-wait // 60)} minutes.", retry_after=wait)
    with c.db.session() as s:
        user = s.scalar(select(User).where(func.lower(User.email) == email))
        # always run one scrypt verification so response time doesn't reveal whether the email exists
        ok = verify_password(password, user.password_hash if user else DUMMY_HASH)
        if user is None or not ok:
            raise Unauthorized("Incorrect email or password")
        if not user.is_active:
            raise Forbidden("This account has been disabled")
        user.last_login_at = datetime.now(timezone.utc)
        c.login_limiter.reset(email)
        return {"token": _token(c, user), "user": user_out(user)}


def change_password(c: Container, user_id: str, current: str, new: str) -> dict:
    with c.db.session() as s:
        user = s.get(User, user_id)
        if not verify_password(current, user.password_hash):
            # not 401: that means "session invalid" and would sign the browser out over a typo
            raise ValidationFailed("Current password is incorrect")
        validate_credentials(user.email, new)
        user.password_hash = hash_password(new)
        user.token_version += 1  # every existing session is revoked
        return {"token": _token(c, user), "user": user_out(user)}


def revoke_sessions(c: Container, user_id: str) -> None:
    with c.db.session() as s:
        s.get(User, user_id).token_version += 1


def ensure_admin(c: Container) -> None:
    """Create or promote the bootstrap admin from ADMIN_EMAIL / ADMIN_PASSWORD."""
    s_ = c.settings
    if not (s_.admin_email and s_.admin_password):
        return
    email = normalise_email(s_.admin_email)
    with c.db.session() as s:
        user = s.scalar(select(User).where(func.lower(User.email) == email))
        if user is None:
            validate_credentials(email, s_.admin_password.get_secret_value())
            s.add(User(email=email, name="Administrator", role="admin",
                       password_hash=hash_password(s_.admin_password.get_secret_value())))
            log.info("bootstrap admin created")
        elif user.role != "admin" or not user.is_active:
            user.role, user.is_active = "admin", True
            log.info("bootstrap admin promoted")
