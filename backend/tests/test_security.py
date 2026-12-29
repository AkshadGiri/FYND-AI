"""Rate limiting by an unspoofable client address, login throttling, per-user quotas, production docs."""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.core.config import PROJECT_ROOT, Settings
from app.main import create_app
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, login

BAD_LOGIN = {"email": "nobody@example.com", "password": "wrong-password"}


def upload(tc, name: str, body: str | bytes):
    data = body.encode() if isinstance(body, str) else body
    return tc.post("/api/documents/upload", files={"file": (name, data, "text/plain")})


# ------------------------------------------------------------------ client address
def deployed_app(container):
    """The app as Dockerfile.render starts it: same proxy flags, same CLIENT_IP_HEADER."""
    dockerfile = (PROJECT_ROOT / "backend" / "Dockerfile.render").read_text(encoding="utf-8")
    header = re.search(r"CLIENT_IP_HEADER=(\S+)", dockerfile)
    if header:
        container.settings.client_ip_header = header.group(1)
    app = create_app(container)
    trusted = re.search(r"--forwarded-allow-ips '([^']+)'", dockerfile)
    return ProxyHeadersMiddleware(app, trusted_hosts=trusted.group(1)) if trusted else app


def test_rotating_x_forwarded_for_does_not_bypass_the_limit(container):
    container.settings.auth_rate_limit_per_minute = 3
    with TestClient(deployed_app(container)) as tc:
        codes = [tc.post("/api/auth/login", json={**BAD_LOGIN, "email": f"u{i}@example.com"},
                         headers={"X-Forwarded-For": f"10.0.0.{i}, 172.16.0.{i}", "X-Real-IP": f"10.1.0.{i}",
                                  "CF-Connecting-IP": "203.0.113.9"}).status_code for i in range(6)]
        assert codes == [401, 401, 401, 429, 429, 429]
        # a different real client is not affected
        r = tc.post("/api/auth/login", json=BAD_LOGIN, headers={"CF-Connecting-IP": "203.0.113.10"})
        assert r.status_code == 401


def test_client_key_uses_configured_header_only():
    from app.core.security import client_key

    assert client_key({"cf-connecting-ip": "203.0.113.9"}, "10.0.0.1", "CF-Connecting-IP") == "203.0.113.9"
    assert client_key({"cf-connecting-ip": "203.0.113.9"}, "10.0.0.1", None) == "10.0.0.1"  # not behind Cloudflare
    assert client_key({}, "10.0.0.1", "CF-Connecting-IP") == "10.0.0.1"
    assert client_key({"cf-connecting-ip": "junk"}, "10.0.0.1", "CF-Connecting-IP") == "10.0.0.1"
    # one IPv6 customer usually controls a whole /64, so it is one client
    a, b = (client_key({"cf-connecting-ip": ip}, "x", "CF-Connecting-IP") for ip in ("2001:db8::1", "2001:db8::ffff:2"))
    assert a == b == "2001:db8::/64"


def test_rate_limited_response_is_readable_by_the_browser(container):
    """Without CORS headers the browser hides the 429 and the page only sees "Failed to fetch"."""
    container.settings.rate_limit_per_minute = 1
    origin = container.settings.cors_origins[0]
    with TestClient(create_app(container)) as tc:
        codes = [tc.get("/api/auth/config", headers={"Origin": origin}) for _ in range(2)]
        assert [r.status_code for r in codes] == [200, 429]
        assert codes[1].headers["access-control-allow-origin"] == origin


def test_cors_preflight_does_not_use_up_the_limit(container):
    container.settings.rate_limit_per_minute = 2
    h = {"Origin": container.settings.cors_origins[0], "Access-Control-Request-Method": "GET"}
    with TestClient(create_app(container)) as tc:
        assert [tc.options("/api/auth/config", headers=h).status_code for _ in range(5)] == [200] * 5
        assert tc.get("/api/auth/config").status_code == 200


# ------------------------------------------------------------------ limiter memory
def test_rate_limiter_evicts_old_entries(monkeypatch):
    from app.core import security

    now = [0.0]
    monkeypatch.setattr(security.time, "monotonic", lambda: now[0])
    rl = security.RateLimiter(2)
    for i in range(500):
        rl.allow(f"client-{i}")
    now[0] = 61
    assert rl.allow("new")
    assert len(rl._hits) == 1
    capped = security.RateLimiter(2, max_keys=100)
    for i in range(500):
        capped.allow(f"client-{i}")
    assert len(capped._hits) <= 100


# ------------------------------------------------------------------ failed logins per email
def test_failed_logins_are_throttled_per_email(settings, llm, monkeypatch):
    from app.core import security
    from app.services.container import build_container
    from tests.conftest import LexicalReranker

    settings.login_max_failures = 3
    settings.client_ip_header = "CF-Connecting-IP"
    c = build_container(settings, reranker=LexicalReranker(), llm=llm)
    c.db.create_all()
    with TestClient(create_app(c)) as tc:
        def attempt(pw: str, i: int, email: str = ADMIN_EMAIL):
            return tc.post("/api/auth/login", json={"email": email, "password": pw}, headers={"CF-Connecting-IP": f"203.0.113.{i}"})

        # success clears the counter, so ordinary typos never add up
        assert [attempt("nope", 1).status_code, attempt("nope", 2).status_code] == [401, 401]
        assert attempt(ADMIN_PASSWORD, 3).status_code == 200
        # an attacker using many addresses is stopped, in any letter case
        assert [attempt("nope", i, ADMIN_EMAIL.upper() if i % 2 else ADMIN_EMAIL).status_code for i in range(4, 7)] == [401] * 3
        r = attempt(ADMIN_PASSWORD, 7)
        assert r.status_code == 429 and int(r.headers["Retry-After"]) > 0
        assert "sign-in attempts" in r.json()["error"]["message"]
        # unknown emails behave the same, so the throttle does not reveal who has an account
        assert [attempt("nope", i, "ghost@example.com").status_code for i in range(8, 12)] == [401, 401, 401, 429]
        real = security.time.monotonic()
        monkeypatch.setattr(security.time, "monotonic", lambda: real + settings.login_failure_window_minutes * 60 + 1)
        assert attempt(ADMIN_PASSWORD, 12).status_code == 200


# ------------------------------------------------------------------ per-user quotas
def test_document_count_quota(container, make_user, client):
    container.settings.max_documents_per_user = 2
    alice, bob = make_user(), make_user("bob@example.com", "bob-password-12")
    first = upload(alice, "1.txt", "first document text").json()["document"]["id"]
    assert upload(alice, "2.txt", "second document text").status_code == 202
    r = upload(alice, "3.txt", "third document text")
    assert r.status_code == 403 and r.json()["error"]["code"] == "quota_exceeded"
    assert "2 documents" in r.json()["error"]["message"]
    assert upload(bob, "1.txt", "first document text").status_code == 202  # limits are per user
    assert alice.delete(f"/api/documents/{first}").status_code == 204
    assert upload(alice, "3.txt", "third document text").status_code == 202  # deleting frees the slot
    assert [upload(client, f"{i}.txt", f"admin text {i}").status_code for i in range(3)] == [202] * 3  # admins are exempt


def test_storage_quota(container, make_user):
    container.settings.max_storage_mb_per_user = 1
    alice = make_user()
    assert upload(alice, "a.txt", b"a " * 300_000).status_code == 202
    r = upload(alice, "b.txt", b"b " * 300_000)
    assert r.status_code == 403 and "1 MB" in r.json()["error"]["message"]
    assert upload(alice, "small.txt", "still fits").status_code == 202


def test_daily_question_quota(container, make_user, client, monkeypatch):
    from app.services import quotas

    container.settings.max_questions_per_day = 2
    alice, bob = make_user(), make_user("bob@example.com", "bob-password-12")
    ask = lambda tc, path="/api/chat/query": tc.post(path, json={"query": "What is it?"})  # noqa: E731
    assert ask(alice).status_code == 200
    assert ask(alice, "/api/chat/stream").status_code == 200  # both endpoints share one allowance
    for path in ("/api/chat/query", "/api/chat/stream"):
        r = ask(alice, path)
        assert r.status_code == 429 and r.json()["error"]["code"] == "quota_exceeded"
        assert "2 questions" in r.json()["error"]["message"] and int(r.headers["Retry-After"]) > 0
    assert ask(bob).status_code == 200
    assert [ask(client).status_code for _ in range(3)] == [200] * 3  # admins are exempt
    tomorrow = datetime.now(timezone.utc) + timedelta(days=1)
    monkeypatch.setattr(quotas, "_utcnow", lambda: tomorrow)
    assert ask(alice).status_code == 200


def test_zero_means_unlimited(container, make_user):
    for name in ("max_documents_per_user", "max_storage_mb_per_user", "max_questions_per_day"):
        setattr(container.settings, name, 0)
    alice = make_user()
    assert upload(alice, "a.txt", "some text").status_code == 202
    assert alice.post("/api/chat/query", json={"query": "What?"}).status_code == 200


def test_parallel_questions_cannot_overshoot_the_quota(container, make_user):
    from concurrent.futures import ThreadPoolExecutor

    container.settings.max_questions_per_day = 3
    alice = make_user()
    with ThreadPoolExecutor(8) as pool:
        codes = list(pool.map(lambda _: alice.post("/api/chat/query", json={"query": "What?"}).status_code, range(8)))
    assert sorted(codes) == [200] * 3 + [429] * 5


# ------------------------------------------------------------------ API docs
@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"])
def test_api_docs_are_off_in_production(container, path):
    prod = Settings(_env_file=None, environment="production", jwt_secret="x" * 40)
    assert TestClient(create_app(settings=prod)).get(path).status_code == 404
    assert TestClient(create_app(container)).get(path).status_code == 200
