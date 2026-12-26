"""BM25 keyword retrieval (rank-bm25) with a tokenizer that respects technical terms.

rank-bm25 has no incremental API, so the Okapi model is rebuilt lazily after
mutations. The index is pure derived state: it is rebuilt from the chunks
persisted in PostgreSQL at startup (see ``services.container``).
"""

from __future__ import annotations

import re
import threading

from rank_bm25 import BM25Okapi

from app.retrieval.types import ChunkRecord, ScoredChunk

STOPWORDS = frozenset(
    "a an and are as at be but by for from has have how i if in into is it its of on or s so such t that the their "
    "then there these they this to was we what when where which who why will with you your do does did can could "
    "should would about after before over under than also not no".split()
)

# Keep identifiers like ERR_CONNECTION_REFUSED, HTTP/2, v1.2.3, max_connections, Content-Type intact.
_TOKEN_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_./:\-]*[A-Za-z0-9]|[A-Za-z0-9]")
_SPLIT_RE = re.compile(r"[_./:\-]+")


def tokenize(text: str) -> list[str]:
    tokens: list[str] = []
    for raw in _TOKEN_RE.findall(text):
        tok = raw.lower()
        parts = [p for p in _SPLIT_RE.split(tok) if p]
        if len(parts) > 1:
            tokens.append(tok)  # exact compound identifier
            tokens.extend(p for p in parts if p not in STOPWORDS)
        elif tok not in STOPWORDS:
            tokens.append(tok)
    return tokens


class LuceneBM25(BM25Okapi):
    """BM25Okapi with Lucene's always-positive IDF: log(1 + (N - n + 0.5) / (n + 0.5)).

    rank-bm25's classic IDF turns negative for terms present in more than half of the
    chunks, which on small corpora makes a matching chunk score *below* a non-matching one.
    """

    def _calc_idf(self, nd):  # noqa: D401 - rank_bm25 hook
        import math

        for word, freq in nd.items():
            self.idf[word] = math.log(1 + (self.corpus_size - freq + 0.5) / (freq + 0.5))


class BM25Index:
    def __init__(self, k1: float = 1.5, b: float = 0.75) -> None:
        self.k1, self.b = k1, b
        self._chunks: dict[str, ChunkRecord] = {}
        self._tokens: dict[str, list[str]] = {}
        self._order: list[str] = []
        self._bm25: BM25Okapi | None = None
        self._dirty = True
        self._lock = threading.RLock()

    def __len__(self) -> int:
        return len(self._chunks)

    def add(self, chunks: list[ChunkRecord]) -> None:
        with self._lock:
            for c in chunks:
                self._chunks[c.chunk_id] = c
                self._tokens[c.chunk_id] = tokenize(c.content)
            self._dirty = True

    def remove_document(self, document_id: str) -> int:
        with self._lock:
            ids = [cid for cid, c in self._chunks.items() if c.document_id == document_id]
            for cid in ids:
                del self._chunks[cid]
                del self._tokens[cid]
            self._dirty = True
            return len(ids)

    def clear(self) -> None:
        with self._lock:
            self._chunks.clear()
            self._tokens.clear()
            self._dirty = True

    def document_chunk_count(self, document_id: str) -> int:
        return sum(1 for c in self._chunks.values() if c.document_id == document_id)

    def _ensure(self) -> None:
        if self._dirty:
            self._order = list(self._chunks.keys())
            corpus = [self._tokens[cid] or ["__empty__"] for cid in self._order]
            self._bm25 = LuceneBM25(corpus, k1=self.k1, b=self.b) if corpus else None
            self._dirty = False

    def search(self, query: str, top_k: int, document_ids: list[str] | None = None,
               owner_id: str | None = None) -> list[ScoredChunk]:
        q = tokenize(query)
        with self._lock:
            self._ensure()
            if not q or self._bm25 is None:
                return []
            scores = self._bm25.get_scores(q)
            allowed = set(document_ids) if document_ids else None
            cands = [
                (float(s), cid)
                for s, cid in zip(scores, self._order)
                if s > 0 and (allowed is None or self._chunks[cid].document_id in allowed)
                and (owner_id is None or self._chunks[cid].metadata.get("owner_id") == owner_id)
            ]
            cands.sort(key=lambda x: (-x[0], x[1]))
            return [
                ScoredChunk(chunk=self._chunks[cid], score=round(s, 6), rank=i, method="bm25")
                for i, (s, cid) in enumerate(cands[:top_k], start=1)
            ]
