"""RAGAS evaluation (Context Precision, Context Recall, Faithfulness, Answer Relevancy).

The evaluator LLM is configured separately from the generator (EVALUATOR_* env vars,
falling back to LLM_*). If no evaluator is configured, or ragas is not installed,
the metrics are reported as *skipped* with a reason – never estimated.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from app.core.logging import get_logger

log = get_logger(__name__)

RAGAS_METRICS = ("context_precision", "context_recall", "faithfulness", "answer_relevancy")


@dataclass
class RagasSample:
    question_id: str
    question: str
    answer: str
    contexts: list[str]
    ground_truth: str


@dataclass
class RagasOutcome:
    status: str  # completed | skipped | error
    reason: str | None = None
    aggregate: dict = field(default_factory=dict)
    per_question: dict[str, dict] = field(default_factory=dict)

    def summary(self) -> dict:
        return {"status": self.status, "reason": self.reason, **self.aggregate}


def _clean(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(f) else round(f, 4)


class RagasEvaluator:
    def __init__(self, settings) -> None:
        self.settings = settings

    def unavailable_reason(self) -> str | None:
        s = self.settings
        if not s.evaluator_configured:
            return "No evaluator LLM configured (set EVALUATOR_API_KEY or LLM_API_KEY)."
        try:
            import ragas  # noqa: F401
            import langchain_openai  # noqa: F401
        except ImportError as exc:
            return f"ragas / langchain-openai not installed: {exc}"
        return None

    def evaluate(self, samples: list[RagasSample]) -> RagasOutcome:
        if reason := self.unavailable_reason():
            return RagasOutcome("skipped", reason)
        if not samples:
            return RagasOutcome("skipped", "No answerable samples to evaluate.")
        try:
            return self._run(samples)
        except Exception as exc:  # third-party failures must not kill the run
            log.exception("ragas evaluation failed")
            return RagasOutcome("error", f"{type(exc).__name__}: {exc}")

    def _run(self, samples: list[RagasSample]) -> RagasOutcome:
        from langchain_openai import ChatOpenAI, OpenAIEmbeddings
        from ragas import EvaluationDataset, evaluate
        from ragas.embeddings import LangchainEmbeddingsWrapper
        from ragas.llms import LangchainLLMWrapper
        from ragas.metrics import Faithfulness, LLMContextPrecisionWithReference, LLMContextRecall, ResponseRelevancy

        s = self.settings
        key = (s.evaluator_api_key or s.llm_api_key).get_secret_value()
        base = s.evaluator_api_base or s.llm_api_base
        llm = LangchainLLMWrapper(ChatOpenAI(model=s.evaluator_model or s.llm_model, api_key=key, base_url=base, temperature=0))
        emb = LangchainEmbeddingsWrapper(OpenAIEmbeddings(model=s.evaluator_embedding_model, api_key=key, base_url=base))

        metric_map = {
            "context_precision": LLMContextPrecisionWithReference(),
            "context_recall": LLMContextRecall(),
            "faithfulness": Faithfulness(),
            "answer_relevancy": ResponseRelevancy(),
        }
        ds = EvaluationDataset.from_list([
            {"user_input": x.question, "retrieved_contexts": x.contexts or [""], "response": x.answer, "reference": x.ground_truth}
            for x in samples
        ])
        result = evaluate(ds, metrics=list(metric_map.values()), llm=llm, embeddings=emb, show_progress=False, raise_exceptions=False)
        df = result.to_pandas()
        name_to_key = {m.name: k for k, m in metric_map.items()}
        per_q: dict[str, dict] = {}
        for i, sample in enumerate(samples):
            row = df.iloc[i]
            per_q[sample.question_id] = {name_to_key[c]: _clean(row[c]) for c in df.columns if c in name_to_key}
        agg = {}
        for key_ in RAGAS_METRICS:
            vals = [v[key_] for v in per_q.values() if v.get(key_) is not None]
            agg[key_] = round(sum(vals) / len(vals), 4) if vals else None
        agg["evaluator_model"] = s.evaluator_model or s.llm_model
        return RagasOutcome("completed", None, agg, per_q)
