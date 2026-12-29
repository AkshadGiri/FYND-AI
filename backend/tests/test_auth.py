"""Authentication, per-user data isolation and admin access."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.auth import create_token, hash_password, verify_password
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, login

DOC_A = "Alice's private runbook: the vault code VAULT-7731 rotates every Tuesday at noon."
DOC_B = "Bob's notes: deploy freeze FREEZE-2201 starts on Friday evenings."


def upload(tc: TestClient, name: str, body: str):
    return tc.post("/api/documents/upload", files={"file": (name, body.encode(), "text/plain")})


# ------------------------------------------------------------------ passwords and tokens
def test_password_hashing():
    h = hash_password("correct horse battery")
    assert h.startswith("scrypt$") and "correct" not in h
    assert verify_password("correct horse battery", h)
    assert not verify_password("wrong", h)
    assert hash_password("same") != hash_password("same")  # random salt
    assert not verify_password("x", "garbage-hash")


def test_unauthenticated_requests_are_rejected(app):
    with TestClient(app) as anon:
        for method, path in [("get", "/api/documents"), ("post", "/api/chat/query"), ("get", "/api/stats"),
                             ("get", "/api/admin/users"), ("get", "/api/evaluation/runs"), ("get", "/api/metrics")]:
            r = anon.post(path, json={"query": "x"}) if method == "post" else anon.get(path)
            assert r.status_code == 401, path
        assert anon.get("/api/health").status_code == 200  # probes stay public
        assert anon.get("/api/auth/config").json() == {"allow_signup": True}


def test_signup_login_me_flow(app):
    with TestClient(app) as tc:
        r = tc.post("/api/auth/signup", json={"email": " New.User@Example.com ", "password": "longenough1", "name": "New"})
        assert r.status_code == 201
        assert r.json()["user"]["email"] == "new.user@example.com" and r.json()["user"]["role"] == "user"
        assert tc.post("/api/auth/signup", json={"email": "new.user@example.com", "password": "longenough1"}).status_code == 409
        assert tc.post("/api/auth/signup", json={"email": "bad", "password": "longenough1"}).status_code == 400
        assert tc.post("/api/auth/signup", json={"email": "a@b.co", "password": "short"}).status_code == 400
        assert tc.post("/api/auth/login", json={"email": "new.user@example.com", "password": "nope-nope"}).status_code == 401
        assert tc.post("/api/auth/login", json={"email": "ghost@example.com", "password": "nope-nope"}).status_code == 401
        login(tc, "NEW.USER@example.com", "longenough1")
        me = tc.get("/api/auth/me").json()
        assert me["email"] == "new.user@example.com" and me["last_login_at"]


def test_bad_and_expired_tokens(app, container):
    with TestClient(app) as tc:
        tc.headers["Authorization"] = "Bearer not-a-jwt"
        assert tc.get("/api/auth/me").status_code == 401
        expired = create_token("someone", "user", 0, container.settings.jwt_secret.get_secret_value(), -1)
        tc.headers["Authorization"] = f"Bearer {expired}"
        r = tc.get("/api/auth/me")
        assert r.status_code == 401 and "expired" in r.json()["error"]["message"].lower()
        forged = create_token("someone", "admin", 0, "a-different-secret-0123456789abcdef", 60)
        tc.headers["Authorization"] = f"Bearer {forged}"
        assert tc.get("/api/admin/users").status_code == 401


def test_password_change_revokes_old_tokens(make_user):
    alice = make_user()
    old = alice.headers["Authorization"]
    r = alice.post("/api/auth/password", json={"current_password": "alice-password-1", "new_password": "alice-password-2"})
    assert r.status_code == 200
    alice.headers["Authorization"] = old
    assert alice.get("/api/auth/me").status_code == 401  # old session revoked
    alice.headers["Authorization"] = f"Bearer {r.json()['token']}"
    assert alice.get("/api/auth/me").status_code == 200


def test_wrong_current_password_is_not_a_session_error(make_user):
    """401 means "your session is invalid" and signs the browser out, so a typo here must not use it."""
    alice = make_user()
    r = alice.post("/api/auth/password", json={"current_password": "wrong-pass", "new_password": "x" * 10})
    assert r.status_code == 400 and r.json()["error"]["message"] == "Current password is incorrect"
    assert alice.get("/api/auth/me").status_code == 200
    alice.headers["Authorization"] = "Bearer invalid"
    r = alice.post("/api/auth/password", json={"current_password": "wrong-pass", "new_password": "x" * 10})
    assert r.status_code == 401


def test_signup_can_be_disabled(app, container):
    container.settings.allow_signup = False
    with TestClient(app) as tc:
        assert tc.post("/api/auth/signup", json={"email": "x@y.zz", "password": "longenough1"}).status_code == 403


# ------------------------------------------------------------------ isolation between users
def test_users_cannot_see_each_others_data(make_user):
    alice, bob = make_user("alice@example.com"), make_user("bob@example.com", "bob-password-12")
    a_doc = upload(alice, "alice.txt", DOC_A).json()["document"]["id"]
    upload(bob, "bob.txt", DOC_B)

    # lists only show your own documents
    assert [d["filename"] for d in alice.get("/api/documents").json()["items"]] == ["alice.txt"]
    assert [d["filename"] for d in bob.get("/api/documents").json()["items"]] == ["bob.txt"]
    # another user's document is indistinguishable from a missing one
    assert bob.get(f"/api/documents/{a_doc}").status_code == 404
    assert bob.delete(f"/api/documents/{a_doc}").status_code == 404
    assert bob.post(f"/api/documents/{a_doc}/reindex").status_code == 404
    assert alice.get(f"/api/documents/{a_doc}").status_code == 200

    # retrieval never crosses users, in every mode
    for mode in ("vector", "bm25", "hybrid", "hybrid_rerank"):
        res = bob.post("/api/retrieval/inspect", json={"query": "VAULT-7731 vault code", "mode": mode}).json()
        names = {c["document_name"] for stage in ("vector_results", "bm25_results", "final_context") for c in res[stage]}
        assert "alice.txt" not in names, mode
    r = bob.post("/api/chat/query", json={"query": "What is the vault code VAULT-7731?"}).json()
    assert all(c["document_name"] != "alice.txt" for c in r["citations"])
    assert "7731" not in r["answer"]

    # conversations are private too
    a_conv = alice.post("/api/chat/query", json={"query": "When does VAULT-7731 rotate?"}).json()["conversation_id"]
    assert bob.get(f"/api/chat/history?conversation_id={a_conv}").status_code == 404
    assert bob.post("/api/chat/query", json={"query": "x", "conversation_id": a_conv}).status_code == 404
    assert bob.get("/api/chat/history").json()["total"] == 1  # only Bob's own conversation
    # a normal user cannot use the admin filters to peek
    a_id = alice.get("/api/auth/me").json()["id"]
    assert bob.get(f"/api/documents?owner_id={a_id}").json()["items"][0]["filename"] == "bob.txt"
    assert all(c["id"] != a_conv for c in bob.get(f"/api/chat/history?user_id={a_id}").json()["items"])


def test_same_file_for_two_users_is_not_a_duplicate(make_user):
    alice, bob = make_user("alice@example.com"), make_user("bob@example.com", "bob-password-12")
    assert upload(alice, "shared.txt", DOC_A).status_code == 202
    assert upload(bob, "shared.txt", DOC_A).status_code == 202  # no cross-user existence leak
    assert upload(alice, "again.txt", DOC_A).status_code == 409


def test_normal_user_is_forbidden_from_admin_areas(make_user):
    alice = make_user()
    for path in ("/api/admin/users", "/api/admin/stats", "/api/evaluation/runs", "/api/evaluation/dataset", "/api/metrics"):
        assert alice.get(path).status_code == 403, path
    assert alice.post("/api/evaluation/run", json={}).status_code == 403
    s = alice.get("/api/stats").json()
    assert s["is_admin"] is False and s["latest_evaluation"] is None and s["config"] == {}


# ------------------------------------------------------------------ admin powers
def test_admin_sees_users_documents_and_chats(client, make_user):
    alice = make_user()
    a_doc = upload(alice, "alice.txt", DOC_A).json()["document"]["id"]
    conv = alice.post("/api/chat/query", json={"query": "When does VAULT-7731 rotate?"}).json()["conversation_id"]
    a_id = alice.get("/api/auth/me").json()["id"]

    users = client.get("/api/admin/users").json()
    row = next(u for u in users["items"] if u["email"] == "alice@example.com")
    assert row["documents"] == 1 and row["questions"] == 1 and row["conversations"] == 1 and row["last_activity_at"]
    assert client.get("/api/admin/users?q=alice").json()["total"] == 1

    assert client.get(f"/api/documents?owner_id={a_id}").json()["items"][0]["id"] == a_doc
    assert "VAULT-7731" in client.get(f"/api/documents/{a_doc}").json()["chunks"][0]["content"]
    hist = client.get(f"/api/chat/history?user_id={a_id}").json()
    assert hist["items"][0]["id"] == conv and hist["items"][0]["messages"][0]["content"].startswith("When does")
    assert client.get(f"/api/chat/history?conversation_id={conv}").status_code == 200

    stats = client.get("/api/admin/stats").json()
    assert stats["users"] == 2 and stats["documents"] == 1 and stats["questions"] == 1

    # admin's own retrieval is still scoped to the admin's own library
    res = client.post("/api/retrieval/search", json={"query": "VAULT-7731", "mode": "bm25"}).json()
    assert res["results"] == []
    # admin can delete a user's document
    assert client.delete(f"/api/documents/{a_doc}").status_code == 204


def test_admin_disables_user_and_session_dies(client, make_user):
    alice = make_user()
    a_id = alice.get("/api/auth/me").json()["id"]
    assert client.patch(f"/api/admin/users/{a_id}", json={"is_active": False}).json()["is_active"] is False
    assert alice.get("/api/documents").status_code == 401  # live token revoked immediately
    with TestClient(alice.app) as tc:
        r = tc.post("/api/auth/login", json={"email": "alice@example.com", "password": "alice-password-1"})
        assert r.status_code == 403
    client.patch(f"/api/admin/users/{a_id}", json={"is_active": True})
    login(alice, "alice@example.com", "alice-password-1")
    assert alice.get("/api/documents").status_code == 200


def test_admin_guards(client):
    me = client.get("/api/auth/me").json()
    assert me["role"] == "admin"
    assert client.patch(f"/api/admin/users/{me['id']}", json={"is_active": False}).status_code == 400
    assert client.patch(f"/api/admin/users/{me['id']}", json={"role": "user"}).status_code == 400
    assert client.patch(f"/api/admin/users/{me['id']}", json={"role": "superuser"}).status_code == 400
    assert client.patch("/api/admin/users/missing", json={"is_active": True}).status_code == 404


def test_bootstrap_admin_is_idempotent(container):
    from sqlalchemy import func, select

    from app.database.models import User
    from app.services.auth_service import ensure_admin

    ensure_admin(container)
    ensure_admin(container)
    with container.db.session() as s:
        assert s.scalar(select(func.count(User.id)).where(User.email == ADMIN_EMAIL)) == 1


def test_production_requires_real_jwt_secret():
    from app.core.config import Settings

    with pytest.raises(ValueError, match="JWT_SECRET"):
        Settings(_env_file=None, environment="production")
    Settings(_env_file=None, environment="production", jwt_secret="x" * 40)


def test_plain_postgres_urls_get_psycopg_driver():
    from app.core.config import Settings

    for raw in ("postgres://u:p@h:5432/db", "postgresql://u:p@h:5432/db"):
        assert Settings(_env_file=None, database_url=raw).database_url == "postgresql+psycopg://u:p@h:5432/db"


def test_blank_jwt_secret_is_treated_as_unset():
    from app.core.config import Settings

    assert Settings(_env_file=None, jwt_secret="").jwt_secret.get_secret_value() == "dev-insecure-change-me"
    with pytest.raises(ValueError, match="JWT_SECRET"):
        Settings(_env_file=None, environment="production", jwt_secret="  ")
