"""Answer generation with citation enforcement.

Flow: evidence gate -> generate -> validate -> (one controlled regeneration) -> validated or safe response.

When no LLM is configured the generator runs in *extractive* mode: it quotes the
most query-relevant sentences of the top passages, each cited. This keeps the
application usable offline and is always labelled as such in the response.
"""

from __future__ import annotations

import math
import re
import time
from dataclasses import dataclass, field
from typing import Iterator

from app.core.exceptions import ProviderError
from app.core.logging import get_logger
from app.core.metrics import latency_tracker
from app.generation.citation_validator import CitationValidator, ValidationReport, content_terms, key_words
from app.generation.llm_provider import LLMProvider
from app.generation.prompt_templates import INSUFFICIENT_EVIDENCE, build_messages, build_regeneration_messages
from app.retrieval.types import FusedChunk, RetrievalMode, RetrievalTrace

log = get_logger(__name__)


@dataclass
class AnswerResult:
    answer: str
    status: str  # verified | partially_verified | failed | insufficient_evidence
    mode: str  # llm | extractive | none
    citations: list[dict]
    validation: dict | None
    attempts: int
    warning: str | None = None
    draft_answers: list[str] = field(default_factory=list)
    usage: dict = field(default_factory=dict)
    generation_ms: float = 0.0
    validation_ms: float = 0.0

    def to_dict(self) -> dict:
        return {k: v for k, v in self.__dict__.items()}


def build_citation_context(final_context: list[FusedChunk]) -> list[dict]:
    """Backend-owned citation map: [n] -> exact chunk, document and page."""
    return [
        {
            "id": i,
            "chunk_id": f.chunk.chunk_id,
            "document_id": f.chunk.document_id,
            "document_name": f.chunk.document_name,
            "page_number": f.chunk.page_number,
            "chunk_index": f.chunk.chunk_index,
            "content": f.chunk.content,
            "rerank_score": f.rerank_score,
        }
        for i, f in enumerate(final_context, start=1)
    ]


def evidence_gate(trace: RetrievalTrace, min_rerank_score: float) -> str | None:
    """Return a reason string when retrieval clearly found nothing usable."""
    if not trace.final_context:
        return "no passages retrieved"
    if trace.mode == RetrievalMode.HYBRID_RERANK:
        top = trace.final_context[0].rerank_score
        if top is not None and top < min_rerank_score:
            return f"top cross-encoder score {top:.2f} below threshold {min_rerank_score}"
    return None


class AnswerGenerator:
    def __init__(self, llm: LLMProvider | None, validator: CitationValidator, min_rerank_score: float = -6.0,
                 max_regenerations: int = 1) -> None:
        self.llm = llm
        self.validator = validator
        self.min_rerank_score = min_rerank_score
        self.max_regenerations = max_regenerations

    # ----------------------------------------------------------------- helpers
    def _validate(self, text: str, ctx: list[dict], result: AnswerResult) -> ValidationReport:
        t0 = time.perf_counter()
        report = self.validator.validate(text, ctx)
        ms = (time.perf_counter() - t0) * 1000
        result.validation_ms += round(ms, 2)
        latency_tracker.record("citation_validation", ms)
        return report

    @staticmethod
    def _mark_cited(ctx: list[dict], report: ValidationReport | None) -> list[dict]:
        cited = set(report.cited_sources) if report else set()
        return [{**c, "cited": c["id"] in cited} for c in ctx]

    def _insufficient(self, ctx: list[dict], reason: str) -> AnswerResult:
        report = self.validator.validate(INSUFFICIENT_EVIDENCE, ctx)
        return AnswerResult(INSUFFICIENT_EVIDENCE, "insufficient_evidence", "none", self._mark_cited(ctx, None),
                            report.to_dict() | {"gate_reason": reason}, 0)

    def _safe_response(self, text: str, report: ValidationReport) -> str:
        kept = [p.text for p in report.paragraphs if p.status in ("supported", "non_factual")]
        kept = [k for k in kept if INSUFFICIENT_EVIDENCE not in k]
        if not any(p.status == "supported" for p in report.paragraphs):
            return INSUFFICIENT_EVIDENCE
        return "\n\n".join(kept)

    def _finalise(self, question: str, ctx: list[dict], draft: str, result: AnswerResult) -> AnswerResult:
        report = self._validate(draft, ctx, result)
        result.draft_answers.append(draft)
        attempts = 1
        while not report.passed and attempts <= self.max_regenerations and self.llm is not None:
            log.info("citation validation failed; regenerating", extra={"status": report.status, "feedback": report.feedback})
            t0 = time.perf_counter()
            try:
                regen = self.llm.complete(build_regeneration_messages(question, ctx, draft, report.feedback))
            except ProviderError:
                break
            result.generation_ms += round((time.perf_counter() - t0) * 1000, 2)
            merge_usage(result.usage, regen.usage)
            draft = regen.text.strip()
            result.draft_answers.append(draft)
            report = self._validate(draft, ctx, result)
            attempts += 1
        result.attempts = attempts
        result.validation = report.to_dict()
        result.status = report.status
        result.citations = self._mark_cited(ctx, report)
        if report.passed or report.status == "partially_verified":
            result.answer = draft
            if report.status == "partially_verified":
                result.warning = "Some claims are only weakly supported by their cited passages."
        else:
            result.answer = self._safe_response(draft, report)
            result.warning = (
                f"The generated answer failed citation validation after {attempts} attempt(s). "
                "Unsupported or uncited content was removed; only verified paragraphs are shown."
            )
            if result.answer == INSUFFICIENT_EVIDENCE:
                result.status = "insufficient_evidence"
        return result

    # ------------------------------------------------------------------ public
    def generate(self, question: str, trace: RetrievalTrace) -> AnswerResult:
        ctx = build_citation_context(trace.final_context)
        if reason := evidence_gate(trace, self.min_rerank_score):
            return self._insufficient(ctx, reason)
        result = AnswerResult("", "pending", "llm" if self.llm else "extractive", [], None, 0)
        t0 = time.perf_counter()
        if self.llm is None:
            draft = extractive_answer(question, ctx)
        else:
            out = self.llm.complete(build_messages(question, ctx))
            draft, result.usage = out.text.strip(), dict(out.usage)
        result.generation_ms = round((time.perf_counter() - t0) * 1000, 2)
        latency_tracker.record("llm_generation", result.generation_ms)
        return self._finalise(question, ctx, draft, result)

    def stream(self, question: str, trace: RetrievalTrace) -> Iterator[tuple[str, object]]:
        """Yields ("sources", ctx), ("token", str)*, then ("final", AnswerResult)."""
        ctx = build_citation_context(trace.final_context)
        yield "sources", [{k: v for k, v in c.items()} for c in ctx]
        if reason := evidence_gate(trace, self.min_rerank_score):
            res = self._insufficient(ctx, reason)
            yield "token", res.answer
            yield "final", res
            return
        result = AnswerResult("", "pending", "llm" if self.llm else "extractive", [], None, 0)
        t0 = time.perf_counter()
        parts: list[str] = []
        if self.llm is None:
            text = extractive_answer(question, ctx)
            for piece in re.findall(r"\S+\s*", text):
                parts.append(piece)
                yield "token", piece
        else:
            for delta in self.llm.stream(build_messages(question, ctx)):
                parts.append(delta)
                yield "token", delta
            result.usage = dict(getattr(self.llm, "last_usage", {}) or {})
        result.generation_ms = round((time.perf_counter() - t0) * 1000, 2)
        latency_tracker.record("llm_generation", result.generation_ms)
        draft = "".join(parts).strip()
        yield "validating", None
        yield "final", self._finalise(question, ctx, draft, result)


def merge_usage(total: dict, extra: dict) -> None:
    for k, v in (extra or {}).items():
        if isinstance(v, (int, float)):
            total[k] = total.get(k, 0) + v


def _prose_sentences(content: str) -> list[str]:
    """Sentences of a passage without its headings. Hard-wrapped lines are rejoined; list items stand alone."""
    blocks: list[str] = []
    new_block = True
    lines = [ln.strip() for ln in content.split("\n")]
    for i, line in enumerate(lines):
        nxt = lines[i + 1] if i + 1 < len(lines) else ""
        at_start = new_block or blocks[-1].endswith((".", "!", "?", ":", ";"))
        if not line or re.match(r"#{1,6}\s|```|[-=*_]{3,}$", line) or (at_start and _is_plain_heading(line, nxt)):
            new_block = True
            continue
        item = re.match(r"([-*•]|\d+[.)])\s+", line)
        if new_block or item:
            blocks.append(line[item.end():] if item else line)
        else:
            blocks[-1] += " " + line
        new_block = False
    return [s.strip() for b in blocks for s in re.split(r"(?<=[.!?])\s+", b) if len(s.split()) >= 4]


def _is_plain_heading(line: str, nxt: str) -> bool:
    """"Section 2. Error codes": short, no closing punctuation, and the next line starts afresh."""
    if line.endswith((".", "!", "?", ":", ";", ",")) or re.match(r"[-*•]\s", line):
        return False
    return len(line.split()) <= (8 if nxt else 12) and (not nxt or not nxt[0].islower()) or line.isupper()


def _roots(text: str) -> set[str]:
    """Content terms cut down so that "acknowledgement" and "acknowledged", or "escalation" and "escalated", match."""
    return {re.sub(r"(?<=\w{4})(ement|ation|ate|at|ion|e)$", "", t) if t.isalpha() else t for t in content_terms(text)}


def extractive_answer(question: str, ctx: list[dict], max_paragraphs: int = 3) -> str:
    """No-LLM fallback: the most question-relevant sentences from the top passages, verbatim and cited.

    A sentence is quoted only if it shares enough of the question's own terms, rarer terms counting more, and is at
    least half as relevant as the best sentence found, or if it covers a part of the question that no quoted sentence
    does. Generic words such as "error" never count.
    """
    q = _roots(" ".join(key_words(question)))
    passages = [(c["id"], [(s, q & _roots(s)) for s in _prose_sentences(c["content"])]) for c in ctx[: max_paragraphs + 2]]
    hits = [m for _, sents in passages for _, m in sents]
    found = set().union(*hits) if hits else set()
    if not found:
        return INSUFFICIENT_EVIDENCE
    weight = {t: math.log(1 + len(hits) / sum(t in m for m in hits)) for t in found}
    total = sum(weight.values())
    need = 2 if len(found) >= 3 else 1
    score = lambda m: sum(weight[t] for t in m) / total if len(m) >= need else 0.0  # noqa: E731
    best = max(map(score, hits))
    chosen: dict[int, set[int]] = {}  # passage -> sentences
    for p, (_, sents) in enumerate(passages):
        good = [i for i, (_, m) in enumerate(sents) if score(m) > 0 and score(m) >= best / 2]
        if good and len(chosen) < max_paragraphs:
            chosen[p] = set(sorted(good, key=lambda i: -score(sents[i][1]))[:2])
    covered = set().union(*(passages[p][1][i][1] for p, idx in chosen.items() for i in idx)) if chosen else set()
    while chosen:
        # two new terms, or one in a passage that is quoted anyway
        new, p, i = max(((len(m - covered), -p, -i) for p, (_, sents) in enumerate(passages) for i, (_, m) in enumerate(sents)
                         if len(m) >= 2 and len(m - covered) >= (1 if p in chosen else 2)
                         and (p in chosen or len(chosen) < max_paragraphs)), default=(0, 0, 0))
        if not new:
            break
        chosen.setdefault(-p, set()).add(-i)
        covered |= passages[-p][1][-i][1]
    paras = [" ".join(passages[p][1][i][0] for i in sorted(chosen[p])) + f" [{passages[p][0]}]" for p in sorted(chosen)]
    return "\n\n".join(paras) if paras else INSUFFICIENT_EVIDENCE
