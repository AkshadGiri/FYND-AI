"""Password hashing and access tokens.

* Passwords: scrypt (Python stdlib, memory-hard) with a per-password random salt,
  stored as ``scrypt$n$r$p$salt$hash``; verification is constant-time.
* Tokens: HS256 JWTs carrying the user id, role and a ``ver`` claim. Every request
  rechecks the user row, so disabling an account or bumping ``token_version``
  (logout everywhere / password change) revokes existing tokens immediately.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import jwt

from app.core.exceptions import Unauthorized, ValidationFailed

_N, _R, _P = 2**14, 8, 1  # ~16 MB per hash: strong, yet fits a 512 MB instance
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PASSWORD = 10  # for new passwords only; sign-in never checks it, so older shorter ones keep working


def _b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=32)
    return f"scrypt${_N}${_R}${_P}${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, digest = stored.split("$")
        if algo != "scrypt":
            return False
        candidate = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p),
                                   dklen=len(base64.b64decode(digest)))
        return hmac.compare_digest(candidate, base64.b64decode(digest))
    except (ValueError, TypeError):
        return False


# A fixed hash used to spend the same time on unknown emails, so login timing doesn't reveal which accounts exist.
DUMMY_HASH = hash_password("timing-equaliser-not-a-real-password")


def normalise_email(email: str) -> str:
    email = email.strip().lower()
    if not EMAIL_RE.match(email) or len(email) > 320:
        raise ValidationFailed("Enter a valid email address")
    return email


def validate_credentials(email: str, password: str) -> str:
    email = normalise_email(email)
    if len(password) < MIN_PASSWORD:
        raise ValidationFailed(f"Password must be at least {MIN_PASSWORD} characters")
    if len(password) > 256:
        raise ValidationFailed("Password is too long")
    return email


@dataclass(frozen=True)
class Principal:
    id: str
    email: str
    role: str

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"


def create_token(user_id: str, role: str, token_version: int, secret: str, expiry_minutes: int) -> str:
    now = datetime.now(timezone.utc)
    claims = {"sub": user_id, "role": role, "ver": token_version, "iat": now, "exp": now + timedelta(minutes=expiry_minutes)}
    return jwt.encode(claims, secret, algorithm="HS256")


def decode_token(token: str, secret: str) -> dict:
    try:
        return jwt.decode(token, secret, algorithms=["HS256"], options={"require": ["sub", "exp", "ver"]})
    except jwt.ExpiredSignatureError as exc:
        raise Unauthorized("Session expired, please sign in again") from exc
    except jwt.InvalidTokenError as exc:
        raise Unauthorized("Invalid authentication token") from exc
