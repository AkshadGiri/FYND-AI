from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.deps import get_container
from app.database.schemas import RetrievalRequest
from app.services.chat_service import run_retrieval
from app.services.container import Container

router = APIRouter(prefix="/api/retrieval", tags=["retrieval"])


@router.post("/search")
def search(req: RetrievalRequest, c: Container = Depends(get_container)):
    """Final ranked chunks for the chosen mode (no generation)."""
    trace = run_retrieval(c, req)
    return {"query": req.query, "mode": trace.mode.value, "results": [r.to_dict() for r in trace.final_context],
            "timings_ms": trace.timings_ms}


@router.post("/inspect")
def inspect(req: RetrievalRequest, c: Container = Depends(get_container)):
    """Every pipeline stage: vector, BM25, RRF, cross-encoder and the final LLM context."""
    return run_retrieval(c, req).to_dict()
