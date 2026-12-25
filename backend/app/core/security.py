"""Upload validation, safe filenames, and an in-memory rate limiter."""

from __future__ import annotations

import io
import re
import threading
import time
import zipfile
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


class RateLimiter:
    """Fixed-window per-client limiter. Good enough for a single-node deployment."""

    def __init__(self, per_minute: int) -> None:
        self.per_minute = per_minute
        self._hits: dict[str, tuple[int, float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            count, start = self._hits.get(key, (0, now))
            if now - start >= 60:
                count, start = 0, now
            count += 1
            self._hits[key] = (count, start)
            return count <= self.per_minute
