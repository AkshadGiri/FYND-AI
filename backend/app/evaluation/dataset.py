"""Evaluation dataset loading and dataset-grounded relevance judgments."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path

from pydantic import BaseModel, Field


class EvalQuestion(BaseModel):
    id: str
    query_type: str
    question: str
    ground_truth: str
    expected_relevant_documents: list[str] = Field(default_factory=list)
    relevant_passages: list[str] = Field(default_factory=list)
    reference_contexts: list[str] = Field(default_factory=list)

    @property
    def answerable(self) -> bool:
        return bool(self.relevant_passages)


class FollowUpCase(BaseModel):
    """A question that is asked after others in the same conversation, or a change of topic."""

    id: str
    history: list[str] = Field(min_length=1)
    question: str
    relevant_passages: list[str] = Field(min_length=1)


class EvalDataset(BaseModel):
    name: str
    version: str
    description: str = ""
    documents: list[str]
    questions: list[EvalQuestion]
    follow_ups: list[FollowUpCase] = Field(default_factory=list)


def load_dataset(path: Path) -> EvalDataset:
    return EvalDataset.model_validate(json.loads(Path(path).read_text(encoding="utf-8")))


def normalise(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("`", "").replace("*", "")).strip().lower()


@dataclass
class RelevanceJudge:
    """chunk is relevant to q  <=>  chunk contains one of q.relevant_passages."""

    chunks: dict[str, str]  # chunk_id -> content
    _norm: dict[str, str] = field(init=False)

    def __post_init__(self) -> None:
        self._norm = {cid: normalise(c) for cid, c in self.chunks.items()}

    def relevant_chunk_ids(self, q: EvalQuestion | FollowUpCase) -> set[str]:
        passages = [normalise(p) for p in q.relevant_passages]
        return {cid for cid, text in self._norm.items() if any(p in text for p in passages)}

    def unmatched_passages(self, q: EvalQuestion | FollowUpCase) -> list[str]:
        """Passages found in no chunk (e.g. split across a chunk boundary) – reported, never silently dropped."""
        return [p for p in q.relevant_passages if not any(normalise(p) in t for t in self._norm.values())]
