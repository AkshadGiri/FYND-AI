"""Domain exceptions mapped to HTTP responses by a central handler in main.py."""

from __future__ import annotations


class FyndError(Exception):
    status_code = 500
    code = "internal_error"

    def __init__(self, message: str, *, status_code: int | None = None, details: dict | None = None,
                 retry_after: int | None = None) -> None:
        super().__init__(message)
        self.message = message
        if status_code is not None:
            self.status_code = status_code
        self.details = details or {}
        self.retry_after = retry_after  # seconds, sent as the Retry-After header


class ValidationFailed(FyndError):
    status_code = 400
    code = "validation_failed"


class NotFound(FyndError):
    status_code = 404
    code = "not_found"


class Conflict(FyndError):
    status_code = 409
    code = "conflict"


class Unauthorized(FyndError):
    status_code = 401
    code = "unauthorized"


class Forbidden(FyndError):
    status_code = 403
    code = "forbidden"


class RateLimited(FyndError):
    status_code = 429
    code = "rate_limited"


class QuotaExceeded(FyndError):
    status_code = 403
    code = "quota_exceeded"


class ProviderError(FyndError):
    status_code = 502
    code = "provider_error"


class ProviderNotConfigured(FyndError):
    status_code = 503
    code = "provider_not_configured"
