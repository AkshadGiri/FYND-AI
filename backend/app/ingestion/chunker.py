"""Sentence-aware chunking with token-budgeted overlap.

Tokens are counted with a word/punctuation regex: a model-agnostic approximation
that is stable across embedding providers (subword counts are ~1.2–1.4x higher).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from app.ingestion.parser import ParsedDocument

_TOK = re.compile(r"\w+|[^\w\s]")
_SENT_SPLIT = re.compile(r"(?<=[.!?])\s+(?=[\"'(\[A-Z0-9`#*-])")


def count_tokens(text: str) -> int:
    return len(_TOK.findall(text))


@dataclass
class ChunkingConfig:
    chunk_size: int = 800
    chunk_overlap: int = 120
    max_length: int = 1200
    strategy: str = "sentence"

    def __post_init__(self) -> None:
        if self.chunk_size <= 0:
            raise ValueError("chunk_size must be positive")
        if not 0 <= self.chunk_overlap < self.chunk_size:
            raise ValueError("chunk_overlap must be in [0, chunk_size)")
        self.max_length = max(self.max_length, self.chunk_size)


@dataclass
class TextChunk:
    content: str
    chunk_index: int
    page_number: int | None
    token_count: int
    metadata: dict = field(default_factory=dict)


@dataclass
class _Unit:
    text: str
    page: int | None
    tokens: int
    section: str | None


def _split_long(text: str, limit: int) -> list[str]:
    words = text.split()
    out, cur, cur_tok = [], [], 0
    for w in words:
        t = count_tokens(w)
        if cur and cur_tok + t > limit:
            out.append(" ".join(cur))
            cur, cur_tok = [], 0
        cur.append(w)
        cur_tok += t
    if cur:
        out.append(" ".join(cur))
    return out


def _units(doc: ParsedDocument, cfg: ChunkingConfig) -> list[_Unit]:
    units: list[_Unit] = []
    section = None
    for page in doc.pages:
        for para in re.split(r"\n\s*\n|\n(?=#{1,6} )|\n(?=[-*] )|\n(?=\d+\. )", page.text):
            para = para.strip()
            if not para:
                continue
            heading = re.match(r"^#{1,6}\s+(.+)$", para)
            if heading and "\n" not in para:
                section = heading.group(1).strip()
            sentences = _SENT_SPLIT.split(para.replace("\n", " ")) if cfg.strategy == "sentence" else [para.replace("\n", " ")]
            for s in sentences:
                s = s.strip()
                if not s:
                    continue
                for piece in _split_long(s, cfg.chunk_size) if count_tokens(s) > cfg.chunk_size else [s]:
                    units.append(_Unit(piece, page.page_number, count_tokens(piece), section))
            if units:
                units[-1] = _Unit(units[-1].text + "\n", units[-1].page, units[-1].tokens, units[-1].section)
    return units


def chunk_document(doc: ParsedDocument, cfg: ChunkingConfig) -> list[TextChunk]:
    if cfg.strategy == "fixed":
        return _chunk_fixed(doc, cfg)
    units = _units(doc, cfg)
    chunks: list[TextChunk] = []
    window: list[_Unit] = []
    window_tok = 0
    new_since_emit = 0

    def emit() -> None:
        text = " ".join(u.text.strip() if not u.text.endswith("\n") else u.text.rstrip() + "\n" for u in window)
        text = re.sub(r" *\n *", "\n", text).strip()
        pages = [u.page for u in window if u.page is not None]
        sections = [u.section for u in window if u.section]
        meta = {"page_start": min(pages) if pages else None, "page_end": max(pages) if pages else None}
        if sections:
            meta["section"] = sections[0]
        chunks.append(TextChunk(text, len(chunks), pages[0] if pages else None, count_tokens(text), meta))

    for u in units:
        if window and u.page is not None and u.page != window[-1].page:
            # never span a page boundary: every chunk maps to exactly one citable page
            emit()
            new_since_emit = 0
            window, window_tok = [], 0
        if window and window_tok + u.tokens > cfg.chunk_size:
            emit()
            new_since_emit = 0
            # carry trailing units as overlap, within the overlap budget
            carry, carry_tok = [], 0
            for prev in reversed(window):
                if carry_tok + prev.tokens > cfg.chunk_overlap:
                    break
                carry.insert(0, prev)
                carry_tok += prev.tokens
            # never let overlap push the next chunk past chunk_size (hard bound <= max_length)
            while carry and carry_tok + u.tokens > cfg.chunk_size:
                carry_tok -= carry.pop(0).tokens
            window, window_tok = carry, carry_tok
        window.append(u)
        window_tok += u.tokens
        new_since_emit += 1
    if window and new_since_emit:
        emit()
    return chunks


def _chunk_fixed(doc: ParsedDocument, cfg: ChunkingConfig) -> list[TextChunk]:
    chunks: list[TextChunk] = []
    step = cfg.chunk_size - cfg.chunk_overlap
    for page in doc.pages:
        words = page.text.split()
        for start in range(0, max(1, len(words)), step):
            piece = " ".join(words[start : start + cfg.chunk_size])
            if piece:
                chunks.append(TextChunk(piece, len(chunks), page.page_number, count_tokens(piece),
                                        {"page_start": page.page_number, "page_end": page.page_number}))
            if start + cfg.chunk_size >= len(words):
                break
    return chunks
