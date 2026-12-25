"""Prometheus metrics plus a lightweight in-process latency aggregator for the dashboard."""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from contextlib import contextmanager
from typing import Iterator

from prometheus_client import CollectorRegistry, Counter, Histogram

REGISTRY = CollectorRegistry()

HTTP_REQUESTS = Counter("fynd_http_requests_total", "HTTP requests", ["method", "path", "status"], registry=REGISTRY)
HTTP_ERRORS = Counter("fynd_http_errors_total", "HTTP 5xx / unhandled errors", ["path"], registry=REGISTRY)
STAGE_LATENCY = Histogram(
    "fynd_stage_latency_seconds",
    "Latency of pipeline stages",
    ["stage"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60),
    registry=REGISTRY,
)
LLM_TOKENS = Counter("fynd_llm_tokens_total", "LLM tokens", ["kind"], registry=REGISTRY)
PROVIDER_ERRORS = Counter("fynd_provider_errors_total", "External provider failures", ["provider"], registry=REGISTRY)


class LatencyTracker:
    """Keeps a rolling window of stage latencies (ms) for dashboard averages."""

    def __init__(self, window: int = 500) -> None:
        self._data: dict[str, deque[float]] = defaultdict(lambda: deque(maxlen=window))
        self._lock = threading.Lock()

    def record(self, stage: str, ms: float) -> None:
        with self._lock:
            self._data[stage].append(ms)
        STAGE_LATENCY.labels(stage=stage).observe(ms / 1000)

    def averages(self) -> dict[str, float]:
        with self._lock:
            return {k: round(sum(v) / len(v), 2) for k, v in self._data.items() if v}


latency_tracker = LatencyTracker()


class Timer:
    """Collects per-stage timings for one request (returned in API responses)."""

    def __init__(self) -> None:
        self.timings: dict[str, float] = {}

    @contextmanager
    def stage(self, name: str) -> Iterator[None]:
        start = time.perf_counter()
        try:
            yield
        finally:
            ms = (time.perf_counter() - start) * 1000
            self.timings[name] = round(self.timings.get(name, 0.0) + ms, 2)
            latency_tracker.record(name, ms)
