"""Follow-up questions, conversation management, password rule, upload limits, extractive relevance."""

from __future__ import annotations

import pytest

from app.core.exceptions import ProviderError
from app.generation.answer_generator import AnswerGenerator, extractive_answer
from app.generation.citation_validator import CitationValidator
from app.generation.prompt_templates import INSUFFICIENT_EVIDENCE
from tests.conftest import LexicalReranker, ScriptedLLM

DOC = b"""Error code reference

Error PAY-4012 indicates that the card issuer declined the authorization. Error PAY-4012 is not retryable.

A readiness probe decides whether a pod should receive traffic from a service.
"""


def upload(tc, body: bytes = DOC, name: str = "doc.txt"):
    r = tc.post("/api/documents/upload", files={"file": (name, body, "text/plain")})
    assert r.status_code == 202, r.text


def ask(tc, q: str, conv: str | None = None) -> dict:
    r = tc.post("/api/chat/query", json={"query": q, "conversation_id": conv})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture
def extractive(settings):
    """A client for a deployment without an LLM."""
    from fastapi.testclient import TestClient

    from app.main import create_app
    from app.services.container import build_container

    c = build_container(settings, reranker=LexicalReranker(), llm=None)
    c.db.create_all()
    with TestClient(create_app(c)) as tc:
        r = tc.post("/api/auth/signup", json={"email": "x@example.com", "password": "x-password-12"})
        tc.headers["Authorization"] = f"Bearer {r.json()['token']}"
        yield tc


# ------------------------------------------------------------------ follow-ups
def test_llm_rewrites_a_follow_up_for_retrieval_and_generation(make_user, llm):
    alice = make_user()
    upload(alice)
    llm.responses = ["Error PAY-4012 means the card issuer declined the authorization [1].",
                     "Is error PAY-4012 retryable?", "Error PAY-4012 is not retryable [1]."]
    first = ask(alice, "What does PAY-4012 mean?")
    assert len(llm.calls) == 1 and first["retrieval"]["rewrite"] is None  # nothing to rewrite in a new conversation
    second = ask(alice, "Is it retryable?", first["conversation_id"])
    t = second["retrieval"]
    assert (t["original_query"], t["query"], t["rewrite"]) == ("Is it retryable?", "Is error PAY-4012 retryable?", "llm")
    assert "query_rewrite" in second["timings_ms"]
    rewrite_prompt = llm.calls[1][-1]["content"]
    assert "What does PAY-4012 mean?" in rewrite_prompt and "Is it retryable?" in rewrite_prompt
    generation = "\n".join(m["content"] for m in llm.calls[2])
    assert "Is error PAY-4012 retryable?" in generation
    assert "means the card issuer declined" not in generation  # an earlier answer is never offered as evidence
    # the history keeps what the user typed
    msgs = alice.get(f"/api/chat/history?conversation_id={first['conversation_id']}").json()["items"][0]["messages"]
    assert msgs[2]["content"] == "Is it retryable?" and msgs[3]["trace"]["query"] == "Is error PAY-4012 retryable?"


def test_streaming_follow_up_is_rewritten_too(make_user, llm):
    alice = make_user()
    upload(alice)
    llm.responses = ["Declined [1].", "Is error PAY-4012 retryable?", "Error PAY-4012 is not retryable [1]."]
    conv = ask(alice, "What does PAY-4012 mean?")["conversation_id"]
    body = alice.post("/api/chat/stream", json={"query": "Is it retryable?", "conversation_id": conv}).text
    assert '"query": "Is error PAY-4012 retryable?"' in body and '"original_query": "Is it retryable?"' in body


@pytest.mark.parametrize("bad", ["", "x" * 900])
def test_unusable_rewrite_falls_back_to_key_terms(bad):
    from app.generation.followups import Turn, contextualise

    out = contextualise("Is it retryable?", [Turn("What does PAY-4012 mean?", "Declined.")], ScriptedLLM([bad]))
    assert out.method == "key_terms" and "PAY-4012" in out.query and out.query.startswith("Is it retryable?")


def test_rewrite_survives_a_failing_provider():
    from app.generation.followups import Turn, contextualise

    class Broken:
        def complete(self, *_a, **_k):
            raise ProviderError("down")

    assert contextualise("Is it retryable?", [Turn("What does PAY-4012 mean?", "")], Broken()).method == "key_terms"


def test_without_llm_only_follow_ups_inherit_terms():
    from app.generation.followups import Turn, contextualise

    turns = [Turn("What does error PAY-4012 mean?", "")]
    for q in ("Is it retryable?", "What about refunds?", "Why?", "And who approves that?"):
        out = contextualise(q, turns, None)
        assert "PAY-4012" in out.query and out.method == "key_terms", q
        assert "mean" not in out.query and "error" not in out.query  # generic words add noise, not context
    for q in ("How do covering indexes avoid reading the table?", "LEDG-7700", "What does error PAY-5031 mean?"):
        assert contextualise(q, turns, None).query == q, q  # a new topic must not drag the old one along
    assert contextualise("Is it retryable?", [], None).method is None


def test_follow_up_chain_keeps_the_topic(extractive):
    upload(extractive)
    conv = ask(extractive, "What does error PAY-4012 mean?")["conversation_id"]
    ask(extractive, "Is it retryable?", conv)
    third = ask(extractive, "Why is that?", conv)
    assert "PAY-4012" in third["retrieval"]["query"] and "PAY-4012" in third["answer"]


def test_follow_up_never_reads_another_users_conversation(make_user, llm):
    alice, bob = make_user(), make_user("bob@example.com", "bob-password-12")
    conv = ask(alice, "What does PAY-4012 mean?")["conversation_id"]
    before = len(llm.calls)
    assert bob.post("/api/chat/query", json={"query": "Is it retryable?", "conversation_id": conv}).status_code == 404
    assert "error" in bob.post("/api/chat/stream", json={"query": "Is it retryable?", "conversation_id": conv}).text
    assert len(llm.calls) == before


def test_evaluation_reports_follow_up_cases(container):
    ds = container.evaluation.dataset()
    assert len(ds.follow_ups) >= 8 and len(ds.questions) == 20  # published question set unchanged
    cfg = {"strategies": ["bm25"], "top_k": 5, "include_generation": False, "generation_strategy": "bm25", "chunk_size": 220,
           "chunk_overlap": 40, "vector_top_k": 10, "bm25_top_k": 10, "rrf_k": 60, "rerank_candidates": 20}
    container.generator.llm = container.evaluation.generator.llm = None
    run_id = container.evaluation.create_run(cfg)
    container.evaluation.execute(run_id)
    from app.database.models import EvaluationRun

    with container.db.session() as s:
        f = s.get(EvaluationRun, run_id).metrics["follow_ups"]
    assert f["method"] == "key_terms" and f["cases"] == len(ds.follow_ups)
    assert f["with_context"]["recall@5"] > f["without_context"]["recall@5"]
    assert f["with_context"]["mrr"] > f["without_context"]["mrr"]


# ------------------------------------------------------------------ conversations
def test_rename_and_delete_conversation_are_owner_only(make_user, client):
    alice, bob = make_user(), make_user("bob@example.com", "bob-password-12")
    conv = ask(alice, "What is it?")["conversation_id"]
    url = f"/api/chat/conversations/{conv}"
    for other in (bob, client):  # admins can read chats, not change them
        assert other.patch(url, json={"title": "hacked"}).status_code == 404
        assert other.delete(url).status_code == 404
    assert alice.patch(url, json={"title": "  Payment errors  "}).json()["title"] == "Payment errors"
    assert alice.patch(url, json={"title": "   "}).status_code in (400, 422)
    assert alice.patch(url, json={"title": "x" * 300}).status_code == 422
    assert alice.delete(url).status_code == 204
    assert alice.get(f"/api/chat/history?conversation_id={conv}").status_code == 404
    assert alice.get("/api/chat/history").json()["total"] == 0


def test_history_pages_without_messages(make_user):
    alice = make_user()
    ids = [ask(alice, f"question {i}")["conversation_id"] for i in range(5)]
    seen = []
    for offset in (0, 2, 4):
        p = alice.get(f"/api/chat/history?limit=2&offset={offset}&include_messages=false").json()
        assert p["total"] == 5 and all(c["messages"] == [] for c in p["items"])
        seen += [c["id"] for c in p["items"]]
    assert seen == ids[::-1]


# ------------------------------------------------------------------ passwords
def test_password_minimum_is_ten_everywhere_but_old_ones_still_work(container, make_user):
    from fastapi.testclient import TestClient

    from app.core.auth import hash_password
    from app.database.models import User
    from app.main import create_app

    with container.db.session() as s:
        s.add(User(email="old@example.com", password_hash=hash_password("short8ch"), role="user"))
    with TestClient(create_app(container)) as tc:
        assert tc.get("/api/auth/config").json()["password_min_length"] == 10
        r = tc.post("/api/auth/signup", json={"email": "n@example.com", "password": "ninechars"})
        assert r.status_code == 400 and "10 characters" in r.json()["error"]["message"]
        r = tc.post("/api/auth/login", json={"email": "old@example.com", "password": "short8ch"})
        assert r.status_code == 200
        h = {"Authorization": f"Bearer {r.json()['token']}"}
        body = {"current_password": "short8ch", "new_password": "ninechars"}
        assert tc.post("/api/auth/password", json=body, headers=h).status_code == 400
        assert tc.post("/api/auth/password", json={**body, "new_password": "ten-chars!"}, headers=h).status_code == 200


def test_existing_admin_with_a_short_password_does_not_stop_startup(settings, llm):
    from fastapi.testclient import TestClient

    from app.core.auth import hash_password
    from app.database.models import User
    from app.main import create_app
    from app.services.container import build_container

    settings.admin_password = type(settings.admin_password)("short8ch")
    c = build_container(settings, reranker=LexicalReranker(), llm=llm)
    c.db.create_all()
    with c.db.session() as s:
        s.add(User(email=settings.admin_email, password_hash=hash_password("short8ch"), role="admin"))
    with TestClient(create_app(c)) as tc:
        assert tc.post("/api/auth/login", json={"email": settings.admin_email, "password": "short8ch"}).status_code == 200


# ------------------------------------------------------------------ upload limits
def test_limits_endpoint(container, make_user, client):
    container.settings.max_documents_per_user, container.settings.max_storage_mb_per_user = 3, 1
    alice = make_user()
    upload(alice)
    got = alice.get("/api/documents/limits").json()
    assert got == {"max_upload_mb": 25, "allowed_types": ["pdf", "docx", "txt", "md"], "documents_used": 1, "max_documents": 3,
                   "bytes_used": len(DOC), "max_bytes": 1024 * 1024}
    admin = client.get("/api/documents/limits").json()
    assert admin["max_documents"] is None and admin["max_bytes"] is None


# ------------------------------------------------------------------ extractive answers
def ctx(*contents: str) -> list[dict]:
    return [{"id": i, "content": c, "document_name": "d.md", "page_number": None} for i, c in enumerate(contents, 1)]


def test_extractive_ignores_generic_overlap():
    ans = extractive_answer("What does error PAY-4012 mean?", ctx(
        "Error PAY-4012 indicates that the card issuer declined the authorization.",
        "Exit code 1 usually means an unhandled application error in the container logs.",
        "Dense retrieval struggles with exact identifiers, such as an error code that is new."))
    assert "PAY-4012" in ans and "[1]" in ans and "[2]" not in ans and "[3]" not in ans


def test_extractive_abstains_on_generic_words_only():
    assert extractive_answer("What error does this mean?", ctx("Exit code 1 usually means an unhandled application error.")) == INSUFFICIENT_EVIDENCE


def test_extractive_strips_headings():
    c = ctx("# Kubernetes Guide\n\n## Readiness probes\nA readiness probe decides whether a pod should receive traffic.\n"
            "Section 2. Readiness probe reference\nA failing readiness probe removes the pod from the endpoints.")
    ans = extractive_answer("What does a readiness probe do?", c)
    assert ans == ("A readiness probe decides whether a pod should receive traffic. "
                   "A failing readiness probe removes the pod from the endpoints. [1]")


def test_extractive_keeps_hard_wrapped_sentences_whole():
    ans = extractive_answer("What does a readiness probe do?", ctx("A readiness probe decides whether\na pod should receive traffic from\nthe service."))
    assert ans == "A readiness probe decides whether a pod should receive traffic from the service. [1]"


def test_extractive_answer_still_validates():
    c = ctx("A readiness probe decides whether a pod should receive traffic.")
    assert CitationValidator().validate(extractive_answer("What is a readiness probe?", c), c).status == "verified"
    assert AnswerGenerator(None, CitationValidator()).llm is None


SEV = """SEV1 means customer payments are failing for more than 5 percent of transactions. A SEV1 must be acknowledged by the on-call engineer within 5 minutes and escalated to the incident commander within 15 minutes.

During a SEV1, the incident commander posts a status update in the incident channel every 30 minutes and updates the public status page within 20 minutes of declaration."""
CRASH = """CrashLoopBackOff is a pod state in which the container starts, crashes and restarts again. To diagnose it, run kubectl describe pod to see the last state of the pod. Common causes include a missing environment variable and a failing database connection."""


def test_every_part_of_a_question_can_be_quoted():
    ctx = lambda text: [{"id": 1, "content": text}]  # noqa: E731
    sev = extractive_answer("List the SEV1 obligations: acknowledgement time, escalation time, status update cadence and status page deadline.", ctx(SEV))
    assert "every 30 minutes" in sev and "within 5 minutes" in sev  # acknowledgement ~ acknowledged
    crash = extractive_answer("How do I diagnose a pod in CrashLoopBackOff, and what are its common causes?", ctx(CRASH))
    assert "To diagnose it" in crash and "Common causes include" in crash
