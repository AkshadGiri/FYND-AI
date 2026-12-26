"""int8-quantised ONNX builds of the default MiniLM models, for hosts with ~512 MB of RAM.

Same checkpoints as the fp32 defaults (Xenova's ONNX exports of all-MiniLM-L6-v2 and
ms-marco-MiniLM-L-6-v2), dynamically quantised to int8: about a quarter of the weight size.
On our sample corpus the reranker's top-5 was identical to fp32 for every probe query; vector
top-5 overlapped 29/30. Benchmarks in the README were measured with the fp32 PyTorch models.
"""

from __future__ import annotations

import threading

EMBEDDER_INT8 = "fynd/all-MiniLM-L6-v2-int8"
RERANKER_INT8 = "fynd/ms-marco-MiniLM-L-6-v2-int8"
_INT8_FOR = {
    "sentence-transformers/all-MiniLM-L6-v2": EMBEDDER_INT8,
    "cross-encoder/ms-marco-MiniLM-L-6-v2": RERANKER_INT8,
    "Xenova/ms-marco-MiniLM-L-6-v2": RERANKER_INT8,
}
_registered = False
_lock = threading.Lock()


def register() -> None:
    """Teach fastembed the int8 variants (idempotent)."""
    global _registered
    with _lock:
        if _registered:
            return
        from fastembed import TextEmbedding
        from fastembed.common.model_description import ModelSource, PoolingType
        from fastembed.rerank.cross_encoder import TextCrossEncoder

        TextEmbedding.add_custom_model(model=EMBEDDER_INT8, pooling=PoolingType.MEAN, normalization=True, dim=384,
                                       sources=ModelSource(hf="Xenova/all-MiniLM-L6-v2"), model_file="onnx/model_quantized.onnx")
        TextCrossEncoder.add_custom_model(model=RERANKER_INT8, sources=ModelSource(hf="Xenova/ms-marco-MiniLM-L-6-v2"),
                                          model_file="onnx/model_quantized.onnx")
        _registered = True


def int8_name(model_name: str) -> str:
    """The int8 alias for a default model, or the name unchanged when no int8 build is known."""
    name = _INT8_FOR.get(model_name, model_name)
    if name != model_name:
        register()
    return name
