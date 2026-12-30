"""Independent citation validation.

Two separate questions are answered for every paragraph:

1. *Reference validity* (deterministic): are the cited ids real passages
   retrieved for this question?
2. *Semantic support*: does the cited passage actually back the claim?
   A valid id is NOT automatically a supported citation.

Support is scored per sentence against the passages cited in that sentence
(or, if the sentence has none, the passages cited later in its paragraph):

    lexical  = |content_terms(sentence) ∩ terms(passage)| / |content_terms(sentence)|
    semantic = cosine(embed(sentence), embed(passage))        (when an embedder is supplied)
    support  = max over cited passages of mean(lexical, semantic)

An optional LLM entailment check can veto paragraphs that pass the heuristics.
"""

from __future__ import annotations

import math
import re
from dataclasses import asdict, dataclass, field
from typing import Callable

from app.generation.prompt_templates import ENTAILMENT_PROMPT, INSUFFICIENT_EVIDENCE
from app.retrieval.bm25_search import STOPWORDS

CITE_RE = re.compile(r"\[(\d+(?:\s*[,;]\s*\d+)*)\]")
_WORD = re.compile(r"[a-z0-9][a-z0-9_\-./]*[a-z0-9]|[a-z0-9]")
_SENT = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\[*])")
_EXTRA_STOP = STOPWORDS | {"however", "therefore", "additionally", "also", "may", "might", "can", "using", "used",
                           "use", "one", "two", "many", "more", "most", "other", "both", "each", "some", "any",
                           "which", "while", "because", "according", "document", "documents", "evidence", "passage"}

# Words that match almost any technical text, so sharing one says nothing about relevance.
_GENERIC = frozenset(
    "error errors mean means meaning happen happens work works working make makes do does thing things way ways type kind "
    "example examples detail details information info difference different differ explain describe list give show tell say "
    "issue issues problem problems question answer need needs want know long much actually really else please "
    "get gets got go goes let like happen used useful".split())

PARAGRAPH_STATUSES = ("supported", "weakly_supported", "unsupported", "missing_citation", "invalid_citation", "non_factual")


def _stem(w: str) -> str:
    for suf in ("ings", "ing", "edly", "ed", "ies", "es", "s", "ly"):
        if len(w) > len(suf) + 3 and w.endswith(suf):
            return w[: -len(suf)]
    return w


def content_terms(text: str) -> set[str]:
    return {_stem(w) for w in _WORD.findall(text.lower()) if w not in _EXTRA_STOP and not w.isdigit() or (w.isdigit() and len(w) > 1)}


def key_words(text: str) -> list[str]:
    """Words that carry a question's topic, as written and in order: no stopwords, no generic words."""
    words = re.findall(_WORD.pattern, text, re.IGNORECASE)
    return list(dict.fromkeys(w for w in words if w.lower() not in _EXTRA_STOP and w.lower() not in _GENERIC
                              and (len(w) > 1 or not w.isdigit())))


def parse_citations(text: str) -> list[int]:
    ids: list[int] = []
    for m in CITE_RE.finditer(text):
        ids.extend(int(x) for x in re.split(r"\s*[,;]\s*", m.group(1)))
    return ids


def split_paragraphs(answer: str) -> list[str]:
    paras: list[str] = []
    for block in re.split(r"\n\s*\n", answer.strip()):
        lines = [l for l in block.split("\n") if l.strip()]
        if lines and all(re.match(r"^\s*([-*•]|\d+[.)])\s+", l) for l in lines[1:]) and len(lines) > 1:
            # a list: the lead-in line and every item are validated separately
            paras.extend(l.strip() for l in lines)
        elif lines:
            paras.append(" ".join(l.strip() for l in lines))
    return paras


def is_non_factual(p: str) -> bool:
    bare = CITE_RE.sub("", p).strip()
    if not bare:
        return True
    if re.match(r"^#{1,6}\s", bare) or (bare.startswith("**") and bare.endswith("**") and len(bare) < 90):
        return True  # heading
    if bare.endswith(":") and len(bare.split()) <= 14:
        return True  # list lead-in ("Key differences:")
    if INSUFFICIENT_EVIDENCE.lower().rstrip(".") in bare.lower():
        return True
    if re.match(r"^(the (provided |retrieved )?(evidence|documents?|sources?) (does|do) not|i (could not|couldn't|cannot|can't) find|there is no (information|evidence))", bare.lower()):
        return True  # explicit statement of a gap
    return False


@dataclass
class SentenceCheck:
    text: str
    cited_ids: list[int]
    support_score: float
    best_source: int | None


@dataclass
class ParagraphValidation:
    index: int
    text: str
    status: str
    cited_ids: list[int]
    invalid_ids: list[int] = field(default_factory=list)
    support_score: float | None = None
    sentences: list[SentenceCheck] = field(default_factory=list)
    entailment: str | None = None
    issues: list[str] = field(default_factory=list)


@dataclass
class ValidationReport:
    status: str  # verified | partially_verified | failed | insufficient_evidence
    paragraphs: list[ParagraphValidation]
    citation_coverage: float
    supported_ratio: float
    invalid_citations: list[int]
    cited_sources: list[int]
    feedback: list[str]

    @property
    def passed(self) -> bool:
        return self.status in ("verified", "insufficient_evidence")

    def to_dict(self) -> dict:
        return asdict(self)


def _cos(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)


class CitationValidator:
    def __init__(
        self,
        support_threshold: float = 0.35,
        weak_threshold: float = 0.2,
        embed: Callable[[list[str]], list[list[float]]] | None = None,
        entailment: Callable[[str], str] | None = None,
    ) -> None:
        self.support_threshold = support_threshold
        self.weak_threshold = weak_threshold
        self.embed = embed
        self.entailment = entailment  # takes a prompt, returns model text

    def _support(self, sentence: str, passages: dict[int, str], ids: list[int], emb_cache: dict) -> tuple[float, int | None]:
        terms = content_terms(CITE_RE.sub("", sentence))
        if not terms:
            return 1.0, ids[0] if ids else None
        best, best_id = 0.0, None
        for cid in ids:
            if cid not in passages:
                continue
            lexical = len(terms & content_terms(passages[cid])) / len(terms)
            score = lexical
            if self.embed is not None:
                key = CITE_RE.sub("", sentence)
                if key not in emb_cache:
                    emb_cache[key] = self.embed([key])[0]
                semantic = max(0.0, _cos(emb_cache[key], emb_cache[("p", cid)]))
                score = (lexical + semantic) / 2
            if score > best:
                best, best_id = score, cid
        return round(best, 4), best_id

    def validate(self, answer: str, context: list[dict]) -> ValidationReport:
        passages = {int(c["id"]): c["content"] for c in context}
        emb_cache: dict = {}
        if self.embed is not None and passages:
            for cid, vec in zip(passages, self.embed(list(passages.values()))):
                emb_cache[("p", cid)] = vec

        paras = split_paragraphs(answer)
        if self.embed is not None and passages:
            # one batched embedding call for every sentence instead of one call per sentence
            keys = list(dict.fromkeys(
                CITE_RE.sub("", s) for p in paras for s in _SENT.split(p) if CITE_RE.sub("", s).strip()
            ))
            if keys:
                emb_cache.update(zip(keys, self.embed(keys)))
        results: list[ParagraphValidation] = []
        all_invalid: list[int] = []
        cited: set[int] = set()

        for i, p in enumerate(paras):
            ids = parse_citations(p)
            invalid = sorted({x for x in ids if x not in passages})
            all_invalid.extend(invalid)
            cited.update(x for x in ids if x in passages)
            pv = ParagraphValidation(index=i, text=p, status="supported", cited_ids=ids, invalid_ids=invalid)
            if is_non_factual(p):
                pv.status = "non_factual"
                results.append(pv)
                continue
            if not ids:
                pv.status = "missing_citation"
                pv.issues.append("Factual paragraph has no inline citation")
                results.append(pv)
                continue
            if invalid:
                pv.status = "invalid_citation"
                pv.issues.append(f"Cites ids not in retrieved context: {invalid}")

            sentences = [s for s in _SENT.split(p) if CITE_RE.sub("", s).strip()]
            para_ids = [x for x in ids if x in passages]
            scores = []
            for j, s in enumerate(sentences):
                s_ids = [x for x in parse_citations(s) if x in passages]
                if not s_ids:  # inherit the next citation in the paragraph
                    later = [x for t in sentences[j + 1:] for x in parse_citations(t) if x in passages]
                    s_ids = later[:2] or para_ids
                score, best = self._support(s, passages, s_ids, emb_cache)
                pv.sentences.append(SentenceCheck(CITE_RE.sub("", s).strip(), s_ids, score, best))
                scores.append(score)
            pv.support_score = round(min(scores), 4) if scores else 0.0

            if pv.status != "invalid_citation":
                if pv.support_score < self.weak_threshold:
                    pv.status = "unsupported"
                    weakest = min(pv.sentences, key=lambda x: x.support_score)
                    pv.issues.append(f"Claim not supported by cited passage(s): \"{weakest.text[:160]}\"")
                elif pv.support_score < self.support_threshold:
                    pv.status = "weakly_supported"
                    pv.issues.append("Cited passage only partially overlaps the claim")
                if self.entailment is not None and pv.status in ("supported", "weakly_supported"):
                    evidence = "\n\n".join(f"[{x}] {passages[x]}" for x in sorted(set(para_ids)))
                    verdict = self.entailment(ENTAILMENT_PROMPT.format(evidence=evidence, claim=CITE_RE.sub("", p)))
                    pv.entailment = "NOT_SUPPORTED" if "NOT_SUPPORTED" in verdict.upper() else "SUPPORTED"
                    if pv.entailment == "NOT_SUPPORTED":
                        pv.status = "unsupported"
                        pv.issues.append("LLM entailment check: cited evidence does not entail the claim")
                    elif pv.status == "weakly_supported":
                        pv.status = "supported"
            results.append(pv)

        factual = [r for r in results if r.status != "non_factual"]
        coverage = round(sum(1 for r in factual if r.cited_ids) / len(factual), 4) if factual else 1.0
        supported = round(sum(1 for r in factual if r.status == "supported") / len(factual), 4) if factual else 1.0

        if not factual:
            status = "insufficient_evidence" if INSUFFICIENT_EVIDENCE.lower()[:40] in answer.lower() or not answer.strip() else "verified"
        elif all(r.status == "supported" for r in factual):
            status = "verified"
        elif any(r.status in ("missing_citation", "invalid_citation", "unsupported") for r in factual):
            status = "failed"
        else:
            status = "partially_verified"

        feedback = [f"Paragraph {r.index + 1}: {'; '.join(r.issues)}" for r in results if r.issues]
        return ValidationReport(status, results, coverage, supported, sorted(set(all_invalid)), sorted(cited), feedback)
