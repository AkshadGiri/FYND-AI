"""Text extraction for PDF, DOCX, TXT and Markdown, preserving page numbers where they exist."""

from __future__ import annotations

import io
import re
import unicodedata
from dataclasses import dataclass, field

from app.core.exceptions import ValidationFailed


@dataclass
class ParsedPage:
    page_number: int | None
    text: str


@dataclass
class ParsedDocument:
    pages: list[ParsedPage]
    metadata: dict = field(default_factory=dict)

    @property
    def full_text(self) -> str:
        return "\n\n".join(p.text for p in self.pages)


_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def clean_text(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    text = _CONTROL.sub("", text).replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)  # de-hyphenate PDF line wraps
    text = re.sub(r"[ \t ]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def parse_pdf(data: bytes) -> ParsedDocument:
    from pypdf import PdfReader

    try:
        reader = PdfReader(io.BytesIO(data))
    except Exception as exc:  # pypdf raises many types on corrupt input
        raise ValidationFailed(f"Could not read PDF: {exc}") from exc
    if reader.is_encrypted:
        raise ValidationFailed("Encrypted PDFs are not supported")
    pages = [ParsedPage(i, clean_text(p.extract_text() or "")) for i, p in enumerate(reader.pages, start=1)]
    info = reader.metadata or {}
    meta = {"page_count": len(reader.pages)}
    for key in ("title", "author", "subject", "creator"):
        val = getattr(info, key, None)
        if val:
            meta[key] = str(val)
    return ParsedDocument([p for p in pages if p.text], meta)


def parse_docx(data: bytes) -> ParsedDocument:
    import docx

    try:
        d = docx.Document(io.BytesIO(data))
    except Exception as exc:
        raise ValidationFailed(f"Could not read DOCX: {exc}") from exc
    blocks = [p.text for p in d.paragraphs if p.text.strip()]
    for table in d.tables:
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text.strip()]
            if cells:
                blocks.append(" | ".join(cells))
    cp = d.core_properties
    meta = {k: v for k, v in {"title": cp.title, "author": cp.author, "subject": cp.subject}.items() if v}
    # DOCX has no fixed pagination; page_number stays None rather than being invented.
    return ParsedDocument([ParsedPage(None, clean_text("\n\n".join(blocks)))], meta)


def parse_text(data: bytes, is_markdown: bool) -> ParsedDocument:
    text = data.decode("utf-8-sig")
    meta: dict = {}
    if is_markdown:
        m = re.search(r"^#\s+(.+)$", text, re.MULTILINE)
        if m:
            meta["title"] = m.group(1).strip()
    return ParsedDocument([ParsedPage(None, clean_text(text))], meta)


def parse_document(data: bytes, file_type: str) -> ParsedDocument:
    if file_type == "pdf":
        doc = parse_pdf(data)
    elif file_type == "docx":
        doc = parse_docx(data)
    elif file_type in ("txt", "md"):
        doc = parse_text(data, file_type == "md")
    else:
        raise ValidationFailed(f"Unsupported file type: {file_type}")
    if not doc.full_text.strip():
        raise ValidationFailed("No extractable text found (scanned PDFs need OCR, which is not enabled)")
    doc.metadata["char_count"] = len(doc.full_text)
    return doc
