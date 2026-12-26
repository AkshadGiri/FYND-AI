from __future__ import annotations

import pytest
from sqlalchemy import func, select

from app.core.exceptions import Conflict, ValidationFailed
from app.core.security import safe_filename, validate_upload
from app.database.models import Document, DocumentChunk
from app.ingestion.chunker import ChunkingConfig, chunk_document, count_tokens
from app.ingestion.parser import ParsedDocument, ParsedPage, clean_text, parse_document
from tests.conftest import make_docx, make_pdf

LONG = " ".join(f"Sentence number {i} explains a distinct idea about indexing and caching." for i in range(200))


def test_pdf_extraction_preserves_page_numbers():
    pdf = make_pdf(["Alpha page talks about B-tree indexes.", "Beta page covers ETag revalidation."])
    doc = parse_document(pdf, "pdf")
    assert [p.page_number for p in doc.pages] == [1, 2]
    assert "B-tree" in doc.pages[0].text and "ETag" in doc.pages[1].text
    assert doc.metadata["page_count"] == 2


def test_docx_extraction_and_metadata():
    data = make_docx(["First paragraph about probes.", "Second paragraph about OOMKilled."])
    doc = parse_document(data, "docx")
    assert "OOMKilled" in doc.full_text
    assert doc.metadata["title"] == "Test DOCX"
    assert doc.pages[0].page_number is None  # DOCX pagination is never invented


def test_markdown_title_and_cleaning():
    doc = parse_document("# Title Here\n\nSome   text\r\nwith hyphen-\nated words.".encode(), "md")
    assert doc.metadata["title"] == "Title Here"
    assert "hyphenated" in doc.full_text and "   " not in doc.full_text
    assert clean_text("a\x00b") == "ab"


def test_empty_document_rejected():
    with pytest.raises(ValidationFailed):
        parse_document(b"   \n  ", "txt")


@pytest.mark.parametrize(
    "name,mime,data,msg",
    [
        ("x.exe", "application/octet-stream", b"MZ", "Unsupported"),
        ("x.pdf", "application/pdf", b"not a pdf", "valid PDF"),
        ("x.docx", "application/octet-stream", b"PK\x03\x04garbage", "DOCX"),
        ("x.txt", "text/plain", b"\x00\x01binary", "binary"),
        ("x.txt", "image/png", b"hello", "MIME"),
        ("x.txt", "text/plain", b"", "empty"),
    ],
)
def test_upload_validation_rejects_bad_files(name, mime, data, msg):
    with pytest.raises(ValidationFailed, match=msg):
        validate_upload(name, mime, data, max_mb=1)


def test_upload_size_limit():
    with pytest.raises(ValidationFailed) as e:
        validate_upload("big.txt", "text/plain", b"a" * (1024 * 1024 + 1), max_mb=1)
    assert e.value.status_code == 413


def test_safe_filename_strips_paths():
    assert safe_filename("../../etc/passwd") == "passwd"
    assert safe_filename("C:\\evil\\a<b>.md") == "a_b_.md"


def test_chunking_respects_size_and_overlap():
    cfg = ChunkingConfig(chunk_size=100, chunk_overlap=20)
    chunks = chunk_document(ParsedDocument([ParsedPage(1, LONG)]), cfg)
    assert len(chunks) > 5
    assert all(c.token_count <= 100 for c in chunks)
    assert [c.chunk_index for c in chunks] == list(range(len(chunks)))
    # sentence-aware overlap: the last sentence of chunk i starts chunk i+1
    last_sentence = chunks[0].content.split(". ")[-1].rstrip(".")
    assert chunks[1].content.startswith(last_sentence[:30])


def test_chunking_tracks_page_span_and_sections():
    pages = [ParsedPage(1, "# Intro\n\n" + "Page one sentence about caching. " * 30),
             ParsedPage(2, "Page two sentence about probes. " * 30)]
    chunks = chunk_document(ParsedDocument(pages), ChunkingConfig(chunk_size=80, chunk_overlap=10))
    assert chunks[0].page_number == 1 and chunks[0].metadata["section"] == "Intro"
    assert chunks[-1].page_number == 2
    # chunks never cross a page boundary, so each citation resolves to exactly one page
    assert all(c.metadata["page_start"] == c.metadata["page_end"] == c.page_number for c in chunks)
    assert {c.page_number for c in chunks} == {1, 2}


def test_overlong_sentence_is_split():
    giant = "word " * 500
    chunks = chunk_document(ParsedDocument([ParsedPage(None, giant)]), ChunkingConfig(chunk_size=100, chunk_overlap=0))
    assert all(count_tokens(c.content) <= 100 for c in chunks)
    assert sum(c.token_count for c in chunks) == 500


def test_invalid_chunk_config():
    with pytest.raises(ValueError):
        ChunkingConfig(chunk_size=100, chunk_overlap=100)


def _upload(name="doc.md", text=None):
    text = text or "# Doc\n\n" + " ".join(f"The error code ERR_{i} means subsystem {i} failed." for i in range(80))
    return validate_upload(name, "text/markdown", text.encode(), 5)


def test_full_ingestion_indexes_all_three_stores(container):
    doc_id = container.ingestion.ingest_sync(_upload())
    with container.db.session() as s:
        doc = s.get(Document, doc_id)
        assert doc.ingestion_status == "indexed", doc.ingestion_error
        n = s.scalar(select(func.count(DocumentChunk.id)).where(DocumentChunk.document_id == doc_id))
        chunk = s.scalars(select(DocumentChunk).where(DocumentChunk.document_id == doc_id)).first()
    assert n == doc.total_chunks > 1
    assert container.store.count(doc_id) == n
    assert container.bm25.document_chunk_count(doc_id) == n
    assert chunk.chunk_metadata["token_count"] > 0 and chunk.document_id == doc_id


def test_duplicate_document_detected(container):
    container.ingestion.ingest_sync(_upload("a.md"))
    with pytest.raises(Conflict) as e:
        container.ingestion.register(_upload("renamed.md"))
    assert "document_id" in e.value.details


def test_delete_removes_from_every_store(container):
    keep = container.ingestion.ingest_sync(_upload("keep.md", "Kubernetes probes keep pods healthy. " * 40))
    doc_id = container.ingestion.ingest_sync(_upload())
    container.ingestion.delete(doc_id)
    with container.db.session() as s:
        assert s.get(Document, doc_id) is None
        assert s.scalar(select(func.count(DocumentChunk.id)).where(DocumentChunk.document_id == doc_id)) == 0
    assert container.store.count(doc_id) == 0
    assert container.bm25.document_chunk_count(doc_id) == 0
    assert container.bm25.document_chunk_count(keep) > 0  # other documents untouched


def test_failed_ingestion_leaves_no_orphans(container, monkeypatch):
    def boom(texts):
        raise RuntimeError("embedding service down")

    monkeypatch.setattr(container.embedder, "embed_documents", boom)
    doc_id = container.ingestion.ingest_sync(_upload())
    with container.db.session() as s:
        doc = s.get(Document, doc_id)
        assert doc.ingestion_status == "failed" and "embedding service down" in doc.ingestion_error
    assert container.store.count(doc_id) == 0 and container.bm25.document_chunk_count(doc_id) == 0


def test_reindex_is_idempotent(container):
    doc_id = container.ingestion.ingest_sync(_upload())
    first = container.store.count(doc_id)
    container.ingestion.mark_for_reindex(doc_id)
    container.ingestion.process(doc_id)
    assert container.store.count(doc_id) == first
    assert container.bm25.document_chunk_count(doc_id) == first


def test_bm25_rebuilds_from_database_after_restart(container):
    doc_id = container.ingestion.ingest_sync(_upload())
    expected = container.bm25.document_chunk_count(doc_id)
    container.bm25.clear()
    assert container.bm25.search("ERR_7", 5) == []
    assert container.ingestion.rebuild_bm25() == expected
    assert container.bm25.search("ERR_7", 5)[0].chunk.document_id == doc_id


def test_bm25_resyncs_when_another_process_wrote_chunks(container):
    """Simulates the CLI seeder: chunks land in the DB but not in this process's BM25 index."""
    doc_id = container.ingestion.ingest_sync(_upload())
    container.bm25.clear()  # this process never saw the write
    assert container.ingestion.sync_bm25_if_stale(min_interval_s=0) is True
    assert container.bm25.document_chunk_count(doc_id) > 0
    assert container.ingestion.sync_bm25_if_stale(min_interval_s=0) is False  # already in sync


def test_vectors_rebuild_from_database_after_restart(container):
    """Free hosting keeps Qdrant in memory: a restart loses vectors, PostgreSQL restores them."""
    from qdrant_client import QdrantClient

    from app.vectorstore.qdrant_client import QdrantVectorStore

    doc_id = container.ingestion.ingest_sync(_upload())
    expected = container.store.count(doc_id)
    fresh = QdrantVectorStore(QdrantClient(location=":memory:"), "fynd_chunks", container.embedder.dimension)
    container.ingestion.store = fresh
    assert fresh.count() == 0
    assert container.ingestion.rebuild_vectors(batch_size=3) == expected
    assert fresh.count(doc_id) == expected
    hit = fresh.search(container.embedder.embed_query("ERR_7 subsystem 7 failed"), 1)[0]
    assert hit.chunk.document_id == doc_id and hit.chunk.metadata.get("owner_id") is None


def test_embedded_qdrant_survives_concurrent_writers():
    """Background ingestion runs in threads; embedded Qdrant must not corrupt under concurrent delete+upsert."""
    from concurrent.futures import ThreadPoolExecutor

    from qdrant_client import QdrantClient

    from app.retrieval.types import ChunkRecord
    from app.vectorstore.qdrant_client import QdrantVectorStore

    store = QdrantVectorStore(QdrantClient(location=":memory:"), "race", 4)

    def ingest(doc: int) -> None:
        for _ in range(15):
            store.delete_document(f"doc-{doc}")
            chunks = [ChunkRecord(chunk_id=f"{doc}-{i}", document_id=f"doc-{doc}", document_name="d", content="x",
                                  chunk_index=i, page_number=None, metadata={}) for i in range(5)]
            store.upsert(chunks, [[1.0, float(doc), float(i), 0.5] for i in range(5)])

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(ingest, range(8)))
    assert store.count() == 40
