"""Would an "is this answer about the question?" check be safe to switch on? Measured here, not used by the app.

Citation validation proves that a quote matches its source, not that it answers the question. Three candidate scores
are compared on the evaluation dataset:

* cross_encoder: the reranker's score for (question, answer)
* cosine: similarity of the question and answer embeddings
* term_coverage: share of the question's own key terms that appear in the answer

Right answers are the dataset's reference answers, and generated answers that contain a labelled passage. Wrong ones are
reference answers to other questions, and anything generated for a question the documents cannot answer.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.evaluation.dataset import EvalDataset, normalise
from app.generation.citation_validator import CITE_RE, content_terms, key_words
from app.generation.prompt_templates import INSUFFICIENT_EVIDENCE

OTHERS = 5  # wrong answers taken from other questions, per question


@dataclass
class Case:
    question_id: str
    question: str
    answer: str
    source: str  # reference | generated | other_question
    relevant: bool | None  # None: generated, but no labelled passage in it; reported for a person to judge


def build_cases(ds: EvalDataset, generated: dict[str, str]) -> list[Case]:
    cases: list[Case] = []
    answerable = [q for q in ds.questions if q.answerable]
    for i, q in enumerate(ds.questions):
        text = CITE_RE.sub("", generated.get(q.id, "")).strip()
        if text and INSUFFICIENT_EVIDENCE not in text:
            has_passage = any(normalise(p) in normalise(text) for p in q.relevant_passages)
            cases.append(Case(q.id, q.question, text, "generated", (True if has_passage else None) if q.answerable else False))
        if q.answerable:
            cases.append(Case(q.id, q.question, q.ground_truth, "reference", True))
        others = [o for o in answerable if o.id != q.id and not set(o.relevant_passages) & set(q.relevant_passages)]
        for j in range(min(OTHERS, len(others))):
            other = others[(i + j * max(1, len(others) // OTHERS)) % len(others)]
            cases.append(Case(q.id, q.question, other.ground_truth, "other_question", False))
    return cases


def separation(right: list[float], wrong: list[float]) -> dict:
    """AUC, and how many wrong answers would be caught without rejecting any right one (and at a 5% loss)."""
    if not right or not wrong:
        return {}
    auc = sum((r > w) + 0.5 * (r == w) for r in right for w in wrong) / (len(right) * len(wrong))
    out = {"auc": round(auc, 4)}
    for name, lost in (("keep_all", 0), ("lose_5_percent", int(len(right) * 0.05))):
        threshold = sorted(right)[lost]
        out[name] = {"threshold": round(threshold, 4), "wrong_caught": round(sum(w < threshold for w in wrong) / len(wrong), 4)}
    return out


def measure(ds: EvalDataset, generated: dict[str, str], embedder, reranker) -> dict:
    cases = build_cases(ds, generated)
    scores: dict[str, list[float]] = {}
    if reranker is not None:
        scores["cross_encoder"] = [reranker.score(c.question, [c.answer])[0] for c in cases]
    questions = {c.question: embedder.embed_query(c.question) for c in cases}
    answers = embedder.embed_documents([c.answer for c in cases])
    dot = lambda a, b: sum(x * y for x, y in zip(a, b))  # noqa: E731
    scores["cosine"] = [dot(questions[c.question], a) / ((dot(a, a) * dot(questions[c.question], questions[c.question])) ** 0.5 or 1)
                        for c, a in zip(cases, answers)]
    terms = [content_terms(" ".join(key_words(c.question))) for c in cases]
    scores["term_coverage"] = [len(t & content_terms(c.answer)) / len(t) if t else 0.0 for c, t in zip(cases, terms)]
    pick = lambda s, label: [v for v, c in zip(s, cases) if c.relevant is label]  # noqa: E731
    return {
        "right_answers": sum(c.relevant is True for c in cases), "wrong_answers": sum(c.relevant is False for c in cases),
        "scores": {name: separation(pick(s, True), pick(s, False)) for name, s in scores.items()},
        "generated": [{"id": c.question_id, "question": c.question, "relevant": c.relevant, "answer": c.answer,
                       **{name: round(float(s[i]), 4) for name, s in scores.items()}}
                      for i, c in enumerate(cases) if c.source == "generated"],
    }
