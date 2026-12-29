"""FYND RAG FastAPI application."""

from __future__ import annotations

import threading
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import admin, auth, chat, documents, evaluation, health, retrieval
from app.core.config import Settings, get_settings
from app.core.exceptions import FyndError
from app.core.logging import configure_logging, get_logger, request_id_var
from app.core.metrics import HTTP_ERRORS, HTTP_REQUESTS
from app.core.security import RateLimiter, client_key
from app.services.container import Container, build_container

log = get_logger("fynd")


def _startup(c: Container) -> None:
    from app.services.auth_service import ensure_admin

    ensure_admin(c)
    if c.settings.vectors_in_memory:
        # embedded in-memory Qdrant (free hosting): vectors are derived from PostgreSQL chunks
        log.info("vectors rebuilt from database", extra={"chunks": c.ingestion.rebuild_vectors()})
    n = c.ingestion.rebuild_bm25()
    log.info("bm25 index rebuilt from database", extra={"chunks": n})
    pending = c.ingestion.recover_interrupted()
    if pending:
        log.info("re-queuing interrupted ingestions", extra={"documents": pending})
        threading.Thread(target=lambda: [c.ingestion.process(d) for d in pending], daemon=True).start()


def create_app(container: Container | None = None, settings: Settings | None = None) -> FastAPI:
    settings = settings or (container.settings if container else get_settings())
    configure_logging(settings.log_level, settings.log_json)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if getattr(app.state, "container", None) is None:
            app.state.container = build_container(settings)
        _startup(app.state.container)
        yield

    app = FastAPI(
        title="FYND RAG API",
        description="Find the Evidence. Trust the Answer. Hybrid retrieval (vector + BM25 + RRF + cross-encoder) "
                    "with validated inline citations and RAG evaluation.",
        version="1.0.0",
        lifespan=lifespan,
        # the interactive docs map the whole API, so they are for development only
        **({"docs_url": None, "redoc_url": None, "openapi_url": None} if settings.environment == "production" else {}),
    )
    app.state.container = container
    limiter = RateLimiter(settings.rate_limit_per_minute)
    auth_limiter = RateLimiter(settings.auth_rate_limit_per_minute)  # brute-force protection for sign-in/sign-up

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        rid = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:16]
        token = request_id_var.set(rid)
        start = time.perf_counter()
        path_tpl = request.url.path
        try:
            limited = request.url.path.startswith("/api/") and not request.url.path.startswith("/api/health") \
                and request.url.path != "/api/metrics"
            client = client_key(request.headers, request.client.host if request.client else None, settings.client_ip_header)
            is_auth = request.url.path in ("/api/auth/login", "/api/auth/signup") and request.method == "POST"
            blocked = None
            if settings.rate_limit_enabled:
                if limited and not limiter.allow(client):
                    blocked = limiter
                elif is_auth and not auth_limiter.allow(client):
                    blocked = auth_limiter
            if blocked:
                wait = blocked.retry_after(client)
                response = JSONResponse({"error": {"code": "rate_limited", "message": f"Too many requests. Try again in {wait} seconds."}},
                                        status_code=429, headers={"Retry-After": str(wait)})
            else:
                response = await call_next(request)
            route = request.scope.get("route")
            path_tpl = getattr(route, "path", path_tpl)
            response.headers["X-Request-ID"] = rid
            HTTP_REQUESTS.labels(request.method, path_tpl, str(response.status_code)).inc()
            log.info("request", extra={"method": request.method, "path": request.url.path, "status": response.status_code,
                                       "duration_ms": round((time.perf_counter() - start) * 1000, 2)})
            return response
        except Exception:
            HTTP_ERRORS.labels(path_tpl).inc()
            log.exception("unhandled error")
            return JSONResponse({"error": {"code": "internal_error", "message": "Internal server error", "request_id": rid}},
                                status_code=500, headers={"X-Request-ID": rid})
        finally:
            request_id_var.reset(token)

    # Added last so it is outermost: 429 and 500 responses need CORS headers too, or the browser hides them
    # from the page, and preflight requests must not use up the rate limit.
    app.add_middleware(
        CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE"], allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
        expose_headers=["X-Request-ID", "Content-Disposition"],
    )

    @app.exception_handler(FyndError)
    async def fynd_error(_: Request, exc: FyndError):
        return JSONResponse({"error": {"code": exc.code, "message": exc.message, **({"details": exc.details} if exc.details else {})},
                             "request_id": request_id_var.get()}, status_code=exc.status_code,
                            headers={"Retry-After": str(exc.retry_after)} if exc.retry_after else None)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError):
        return JSONResponse({"error": {"code": "invalid_request", "message": "Request validation failed",
                                       "details": jsonable_errors(exc)}}, status_code=422)

    for r in (auth.router, admin.router, documents.router, chat.router, retrieval.router, evaluation.router, health.router):
        app.include_router(r)
    return app


def jsonable_errors(exc: RequestValidationError) -> list[dict]:
    return [{"loc": list(e.get("loc", [])), "msg": e.get("msg"), "type": e.get("type")} for e in exc.errors()]


app = create_app()  # uvicorn app.main:app — the container is built lazily in the lifespan hook
