"""Upload validation, safe filenames, and an in-memory rate limiter."""

from __future__ import annotations

import io
import ipaddress
import math
import re
import threading
import time
import zipfile
from collections.abc import Mapping
from dataclasses import dataclass

from app.core.exceptions import ValidationFailed

ALLOWED_TYPES: dict[str, set[str]] = {
    "pdf": {"application/pdf"},
    "docx": {
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/octet-stream",
        "application/zip",
    },
    "txt": {"text/plain", "application/octet-stream"},
    "md": {"text/markdown", "text/x-markdown", "text/plain", "application/octet-stream"},
}


@dataclass
class ValidatedUpload:
    filename: str
    file_type: str
    data: bytes


def safe_filename(name: str) -> str:
    name = name.replace("\\", "/").split("/")[-1]
    name = re.sub(r"[^A-Za-z0-9._ -]", "_", name).strip(" .")
    return name[:200] or "document"


def _sniff(file_type: str, data: bytes) -> None:
    """Validate that bytes match the declared format (never trust the extension)."""
    if file_type == "pdf":
        if not data.lstrip()[:5].startswith(b"%PDF-"):
            raise ValidationFailed("File content is not a valid PDF")
    elif file_type == "docx":
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                if "word/document.xml" not in zf.namelist():
                    raise ValidationFailed("DOCX archive has no word/document.xml")
        except zipfile.BadZipFile as exc:
            raise ValidationFailed("File content is not a valid DOCX archive") from exc
    else:
        if b"\x00" in data[:8192]:
            raise ValidationFailed("Text file contains binary data")
        try:
            data.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise ValidationFailed("Text file must be UTF-8 encoded") from exc


def validate_upload(filename: str | None, content_type: str | None, data: bytes, max_mb: int) -> ValidatedUpload:
    if not filename:
        raise ValidationFailed("Missing filename")
    clean = safe_filename(filename)
    ext = clean.rsplit(".", 1)[-1].lower() if "." in clean else ""
    if ext == "markdown":
        ext = "md"
    if ext not in ALLOWED_TYPES:
        raise ValidationFailed(f"Unsupported file type '.{ext}'. Allowed: pdf, docx, txt, md")
    if not data:
        raise ValidationFailed("File is empty")
    if len(data) > max_mb * 1024 * 1024:
        raise ValidationFailed(f"File exceeds the {max_mb} MB limit", status_code=413)
    mime = (content_type or "application/octet-stream").split(";")[0].strip().lower()
    if mime not in ALLOWED_TYPES[ext]:
        raise ValidationFailed(f"MIME type '{mime}' does not match extension '.{ext}'")
    _sniff(ext, data)
    return ValidatedUpload(filename=clean, file_type=ext, data=data)


def client_key(headers: Mapping[str, str], peer: str | None, trusted_header: str | None) -> str:
    """Address to rate-limit by: the one header our edge proxy sets itself, else the socket peer.

    X-Forwarded-For is never used, because proxies append to whatever the client sent. IPv6 clients are
    grouped by /64, the smallest block a customer normally controls.
    """
    if trusted_header:
        try:
            ip = ipaddress.ip_address(headers.get(trusted_header.lower(), "").strip())
        except ValueError:
            pass
        else:
            return str(ipaddress.ip_network((ip, 64), strict=False)) if ip.version == 6 else str(ip)
    return peer or "unknown"


class RateLimiter:
    """Fixed-window limiter in process memory. Good enough for a single-node deployment."""

    def __init__(self, limit: int, window_seconds: float = 60, max_keys: int = 20_000) -> None:
        self.limit, self.window, self.max_keys = limit, window_seconds, max_keys
        self._hits: dict[str, tuple[int, float]] = {}  # ordered by window start, oldest first
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            self._evict(now)
            count, start = self._hits.get(key, (0, now))
            self._hits[key] = (count + 1, start)
            if len(self._hits) > self.max_keys:
                del self._hits[next(iter(self._hits))]
            return count < self.limit

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)

    def retry_after(self, key: str) -> int:
        """Whole seconds until the key's window ends."""
        with self._lock:
            _, start = self._hits.get(key, (0, time.monotonic()))
        return max(1, math.ceil(start + self.window - time.monotonic()))

    def _evict(self, now: float) -> None:
        while self._hits:
            oldest = next(iter(self._hits))
            if now - self._hits[oldest][1] < self.window:
                return
            del self._hits[oldest]
