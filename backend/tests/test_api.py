"""End-to-end API tests: upload -> background ingestion -> retrieval -> chat -> evaluation."""

from __future__ import annotations

import json

import httpx
import pytest

from app.generation.llm_provider import OpenAICompatibleLLM
from app.core.exceptions import ProviderError
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, login, make_pdf

DOC = ("# Ops Guide\n\nError PAY-4012 indicates an issuer currency mismatch and is not retryable. "
       "Engineers should verify the merchant settlement currency.\n\n"
       "A SEV1 must be acknowledged within 5 minutes and escalated within 15 minutes.")


def upload(client, name="ops.md", body=DOC, mime="text/markdown"):
    return client.post("/api/documents/upload", files={"file": (name, body.encode() if isinstance(body, str) else body, mime)})


def test_health_and_readiness(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    r = client.get("/api/health/ready")
    assert r.status_code == 200 and r.json()["checks"]["database"] == "ok" and r.json()["checks"]["vector_store"] == "ok"
    assert r.headers["X-Request-ID"]


def test_document_lifecycle(client):
    r = upload(client)
    assert r.status_code == 202
    doc_id = r.json()["document"]["id"]
    # TestClient runs background tasks before returning, so ingestion is complete here
    d = client.get(f"/api/documents/{doc_id}").json()
    assert d["ingestion_status"] == "indexed" and d["total_chunks"] == len(d["chunks"]) > 0
    lst = client.get("/api/documents?limit=10").json()
    assert lst["total"] == 1 and lst["items"][0]["id"] == doc_id

    dup = upload(client, name="copy.md")
    assert dup.status_code == 409 and dup.json()["error"]["details"]["document_id"] == doc_id

    assert client.post(f"/api/documents/{doc_id}/reindex").status_code == 202
    assert client.get(f"/api/documents/{doc_id}").json()["ingestion_status"] == "indexed"

    assert client.delete(f"/api/documents/{doc_id}").status_code == 204
    assert client.get(f"/api/documents/{doc_id}").status_code == 404
    assert client.post("/api/retrieval/search", json={"query": "PAY-4012", "mode": "bm25"}).json()["results"] == []


def test_pdf_upload_has_page_numbers(client):
    pdf = make_pdf(["Page one text about tokens.", "Page two mentions GW_FAILOVER_SECONDARY flag."])
    doc_id = upload(client, "runbook.pdf", pdf, "application/pdf").json()["document"]["id"]
    res = client.post("/api/retrieval/search", json={"query": "GW_FAILOVER_SECONDARY", "mode": "bm25"}).json()
    assert res["results"][0]["document_id"] == doc_id and res["results"][0]["page_number"] == 2


def test_upload_rejections(client):
    assert upload(client, "a.exe", "x", "application/octet-stream").status_code == 400
    assert upload(client, "a.pdf", "not pdf", "application/pdf").status_code == 400


def test_retrieval_inspect_exposes_every_stage(client):
    upload(client)
    t = client.post("/api/retrieval/inspect", json={"query": "PAY-4012 currency", "mode": "hybrid_rerank"}).json()
    for key in ("vector_results", "bm25_results", "fused_results", "reranked_results", "final_context", "timings_ms"):
        assert key in t
    assert t["final_context"][0]["rerank_score"] is not None
    assert set(t["fused_results"][0]["sources"]) <= {"vector", "bm25"}
    bad = client.post("/api/retrieval/inspect", json={"query": "", "mode": "nope"})
    assert bad.status_code == 422


def test_chat_query_with_validated_citations(client, llm):
    upload(client)
    llm.responses = ["PAY-4012 indicates an issuer currency mismatch and is not retryable [1]."]
    r = client.post("/api/chat/query", json={"query": "What is PAY-4012?"})
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "verified" and body["citations"][0]["cited"]
    assert body["citations"][0]["document_name"] == "ops.md"
    assert {"retrieval_total", "llm_generation", "citation_validation", "total"} <= set(body["timings_ms"])
    hist = client.get(f"/api/chat/history?conversation_id={body['conversation_id']}").json()
    msgs = hist["items"][0]["messages"]
    assert [m["role"] for m in msgs] == ["user", "assistant"] and msgs[1]["validation_status"] == "verified"
    assert msgs[1]["trace"]["final_context"]


def test_chat_insufficient_evidence(client, llm):
    r = client.post("/api/chat/query", json={"query": "What is the refund policy?"}).json()
    assert r["status"] == "insufficient_evidence" and llm.calls == []


def test_chat_stream_sse(client, llm):
    upload(client)
    llm.responses = ["A SEV1 must be acknowledged within 5 minutes [1]."]
    with client.stream("POST", "/api/chat/stream", json={"query": "SEV1 acknowledgement time"}) as r:
        raw = "".join(r.iter_text())
    events = [blk.split("\n")[0].removeprefix("event: ") for blk in raw.strip().split("\n\n")]
    assert events[0] == "meta" and events[1] == "retrieval" and events[2] == "sources"
    assert "token" in events and events[-1] == "final"
    final = json.loads(raw.strip().split("\n\n")[-1].split("data: ", 1)[1])
    assert final["status"] == "verified"


def test_unknown_conversation_404(client):
    assert client.post("/api/chat/query", json={"query": "x", "conversation_id": "nope"}).status_code == 404


def test_evaluation_endpoints(client):
    r = client.post("/api/evaluation/run", json={"strategies": ["bm25", "hybrid"], "generation_strategy": "hybrid",
                                                 "include_generation": False})
    assert r.status_code == 202
    run_id = r.json()["id"]
    run = client.get(f"/api/evaluation/runs/{run_id}").json()
    assert run["status"] == "completed", run["error"]
    assert set(run["metrics"]["retrieval"]) == {"bm25", "hybrid"} and len(run["results"]) == 40
    assert client.get("/api/evaluation/runs").json()["total"] == 1
    assert client.get("/api/evaluation/compare").json()["runs"][0]["id"] == run_id
    assert len(client.get("/api/evaluation/dataset").json()["questions"]) == 20
    csv = client.get(f"/api/evaluation/runs/{run_id}/export?format=csv")
    assert csv.headers["content-type"].startswith("text/csv") and csv.text.count("\n") == 41
    assert client.get(f"/api/evaluation/runs/{run_id}/export?format=json").json()["run"]["id"] == run_id
    assert client.post("/api/evaluation/run", json={"strategies": ["bm25"], "generation_strategy": "hybrid"}).status_code == 400


def test_stats_and_prometheus(client):
    upload(client)
    client.post("/api/chat/query", json={"query": "PAY-4012"})
    s = client.get("/api/stats").json()
    assert s["documents"] == 1 and s["questions"] == 1 and s["avg_retrieval_latency_ms"] is not None
    m = client.get("/api/metrics").text
    assert "fynd_http_requests_total" in m and "fynd_stage_latency_seconds" in m


def test_rate_limiting(container):
    from fastapi.testclient import TestClient

    from app.main import create_app

    container.settings.rate_limit_per_minute = 3
    with TestClient(create_app(container)) as c:
        login(c, ADMIN_EMAIL, ADMIN_PASSWORD)  # sign-in counts toward the general limit too (1 of 3)
        codes = [c.get("/api/documents").status_code for _ in range(3)]
        assert codes == [200, 200, 429]
        assert c.get("/api/health").status_code == 200  # health is never limited


# ---------------------------------------------------------------- LLM provider (mocked HTTP)
def test_openai_compatible_complete_and_stream():
    def handler(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content)
        assert req.headers["Authorization"] == "Bearer k" and body["model"] == "m"
        if body["stream"]:
            chunks = [{"choices": [{"delta": {"content": "Hel"}}]}, {"choices": [{"delta": {"content": "lo"}}]},
                      {"choices": [], "usage": {"prompt_tokens": 3, "completion_tokens": 2}}]
            sse = "".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n"
            return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})
        return httpx.Response(200, json={"model": "m", "choices": [{"message": {"content": "Hi"}}],
                                         "usage": {"prompt_tokens": 3, "completion_tokens": 1}})

    llm = OpenAICompatibleLLM("http://x/v1", "k", "m", transport=httpx.MockTransport(handler))
    out = llm.complete([{"role": "user", "content": "x"}])
    assert out.text == "Hi" and out.usage["completion_tokens"] == 1
    assert "".join(llm.stream([{"role": "user", "content": "x"}])) == "Hello"
    assert llm.last_usage["completion_tokens"] == 2


def test_openai_compatible_errors_are_wrapped():
    llm = OpenAICompatibleLLM("http://x/v1", "k", "m", transport=httpx.MockTransport(lambda r: httpx.Response(500)))
    with pytest.raises(ProviderError, match="HTTP 500"):
        llm.complete([{"role": "user", "content": "x"}])
