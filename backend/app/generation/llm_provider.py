"""Provider-independent LLM client for any OpenAI-compatible /chat/completions API
(OpenAI, Azure-compatible gateways, Groq, Together, OpenRouter, vLLM, Ollama, LM Studio...)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Iterator, Protocol

import httpx

from app.core.exceptions import ProviderError
from app.core.metrics import LLM_TOKENS, PROVIDER_ERRORS


@dataclass
class LLMResult:
    text: str
    model: str
    usage: dict = field(default_factory=dict)


class LLMProvider(Protocol):
    model: str

    def complete(self, messages: list[dict], **kw) -> LLMResult: ...

    def stream(self, messages: list[dict], **kw) -> Iterator[str]: ...


class OpenAICompatibleLLM:
    def __init__(self, api_base: str, api_key: str, model: str, temperature: float = 0.1,
                 max_tokens: int = 900, timeout: float = 60.0, transport: httpx.BaseTransport | None = None) -> None:
        self.model = model
        self.temperature = temperature
        self.max_tokens = max_tokens
        self._url = api_base.rstrip("/") + "/chat/completions"
        self._client = httpx.Client(
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            timeout=httpx.Timeout(timeout, connect=10.0),
            transport=transport,
        )
        self.last_usage: dict = {}

    def _body(self, messages: list[dict], stream: bool, **kw) -> dict:
        body = {
            "model": self.model,
            "messages": messages,
            "temperature": kw.get("temperature", self.temperature),
            "max_tokens": kw.get("max_tokens", self.max_tokens),
            "stream": stream,
        }
        if stream:
            body["stream_options"] = {"include_usage": True}
        return body

    def _record_usage(self, usage: dict | None) -> dict:
        usage = usage or {}
        for kind in ("prompt_tokens", "completion_tokens"):
            if usage.get(kind):
                LLM_TOKENS.labels(kind=kind).inc(usage[kind])
        self.last_usage = usage
        return usage

    def complete(self, messages: list[dict], **kw) -> LLMResult:
        try:
            resp = self._client.post(self._url, json=self._body(messages, False, **kw))
            resp.raise_for_status()
            data = resp.json()
        except (httpx.HTTPError, ValueError) as exc:
            PROVIDER_ERRORS.labels(provider="llm").inc()
            raise ProviderError(f"LLM request failed: {_describe(exc)}") from exc
        try:
            text = data["choices"][0]["message"]["content"] or ""
        except (KeyError, IndexError, TypeError) as exc:
            PROVIDER_ERRORS.labels(provider="llm").inc()
            raise ProviderError("LLM returned an unexpected response shape") from exc
        return LLMResult(text=text, model=data.get("model", self.model), usage=self._record_usage(data.get("usage")))

    def stream(self, messages: list[dict], **kw) -> Iterator[str]:
        self.last_usage = {}
        try:
            with self._client.stream("POST", self._url, json=self._body(messages, True, **kw)) as resp:
                if resp.status_code >= 400:
                    resp.read()
                    resp.raise_for_status()
                for line in resp.iter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    payload = line[5:].strip()
                    if payload == "[DONE]":
                        break
                    try:
                        evt = json.loads(payload)
                    except json.JSONDecodeError:
                        continue
                    if evt.get("usage"):
                        self._record_usage(evt["usage"])
                    for choice in evt.get("choices") or []:
                        delta = (choice.get("delta") or {}).get("content")
                        if delta:
                            yield delta
        except httpx.HTTPError as exc:
            PROVIDER_ERRORS.labels(provider="llm").inc()
            raise ProviderError(f"LLM stream failed: {_describe(exc)}") from exc


def _describe(exc: Exception) -> str:
    if isinstance(exc, httpx.HTTPStatusError):
        return f"HTTP {exc.response.status_code}"
    if isinstance(exc, httpx.TimeoutException):
        return "timeout"
    return type(exc).__name__


def build_llm(settings) -> OpenAICompatibleLLM | None:
    if not settings.llm_configured:
        return None
    return OpenAICompatibleLLM(
        settings.llm_api_base, settings.llm_api_key.get_secret_value(), settings.llm_model,
        settings.llm_temperature, settings.llm_max_tokens, settings.llm_timeout_seconds,
    )
