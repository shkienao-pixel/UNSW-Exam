"""Use a real, isolated Chroma store. No model downloads or external providers."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.services.retrieval import catalog, indexing, vectors
from app.services.retrieval.chunking import _approx_tokens, chunk_pages
from app.services.retrieval.dense_retriever import ChunkHit, dense_retrieve
from app.services.retrieval.multi_retriever import _db_fallback, _enrich
from app.services.retrieval.sparse_retriever import sparse_retrieve

COURSE = "77777777-2222-4222-9222-222222222222"


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setenv("ANONYMIZED_TELEMETRY", "False")
    monkeypatch.setattr(
        vectors,
        "get_settings",
        lambda: SimpleNamespace(chroma_path=tmp_path, study_embeddings=True),
    )
    monkeypatch.setattr(
        vectors, "get_api_key", lambda *args: pytest.fail("Provider calls are not allowed")
    )
    col = vectors.collection(COURSE)
    yield col
    vectors._client.cache_clear()


def table_with(rows):
    db = MagicMock()
    q = db.table.return_value
    for operation in ("select", "eq", "in_", "order", "limit"):
        getattr(q, operation).return_value = q
    q.execute.return_value.data = rows
    return db


def row(id, aid, text):
    return {"id": id, "artifact_id": aid, "chunk_index": 0, "content": text}


def test_scope_applies_before_nearest_neighbors(store, monkeypatch):
    # A global top-1 query would miss the requested document entirely.
    store.upsert(
        ids=["1", "2", "3"],
        embeddings=[[1.0, 0.0], [0.99, 0.1], [0.1, 0.9]],
        metadatas=[{"artifact_id": str(a)} for a in [7, 7, 9]],
        documents=["Forbidden", "Also forbidden", "Cached text"],
    )
    db = table_with([row(3, 9, "Fresh text")])
    monkeypatch.setattr(vectors, "embed", lambda db, q: [[1.0, 0.0]])
    result = dense_retrieve(db, COURSE, ["gradient"], top_k=1, artifact_ids=[9])
    assert [(r.artifact_id, r.content) for r in result] == [(9, "Fresh text")]
    db.table.return_value.eq.assert_called_once_with("course_id", COURSE)
    db.table.return_value.in_.assert_called_once_with("id", ["3"])
    assert dense_retrieve(table_with([]), COURSE, ["q"], artifact_ids=[9]) == []
    assert dense_retrieve(table_with([row(3, 10, "Other")]), COURSE, ["q"], artifact_ids=[9]) == []


def test_combined_queries_retain_best_match_and_deduplicate(store, monkeypatch):
    store.upsert(
        ids=["1", "2"], embeddings=[[0.8, 0.6], [0.0, 1.0]], metadatas=[{"artifact_id": "7"}] * 2
    )
    db = table_with([row(1, 7, "one"), row(2, 7, "two")])
    monkeypatch.setattr(vectors, "embed", lambda db, q: [[1.0, 0.0], [0.0, 1.0]])
    result = dense_retrieve(db, COURSE, ["梯度", "gradient"], artifact_ids=[7])
    assert [r.chunk_id for r in result] == ["2", "1"]
    assert result[0].score == pytest.approx(1)


def test_new_revision_replaces_old_vectors_without_duplicating_text(store, monkeypatch):
    store.upsert(
        ids=["11", "12"],
        embeddings=[[1.0, 0.0], [0.0, 1.0]],
        metadatas=[{"artifact_id": "7"}, {"artifact_id": "9"}],
    )
    db = MagicMock()
    db.rpc.return_value.execute.return_value.data = ["13"]
    monkeypatch.setattr(vectors, "embed", lambda db, q: [[1.0, 0.0] for _ in q])
    monkeypatch.setattr(
        indexing, "download_artifact_bytes", lambda *_: b"Gradient changes over an image. " * 8
    )
    assert indexing.process_artifact(db, 7, COURSE, "notes.txt", "text", "stored") == 1
    method, payload = db.rpc.call_args.args
    assert method == "replace_material_chunks"
    assert payload["p_passages"][0].startswith("Gradient changes")
    assert set(store.get()["ids"]) == {"12", "13"}
    assert store.get(ids=["13"])["documents"] == [None]
    assert vectors.sync_artifact_doc_type(COURSE, 7, "lecture") == 1
    meta = store.get(ids=["13"])["metadatas"][0]
    assert meta["doc_type"] == "lecture" and meta["artifact_id"] == "7" and meta["chunk_index"] == 0
    assert indexing.purge_artifact_chunks(db, COURSE, 7) == 1
    assert store.get()["ids"] == ["12"]


def test_failed_transactions_do_not_evict_previous_vectors(store, monkeypatch):
    db = MagicMock()
    store.upsert(ids=["11"], embeddings=[[1.0, 0.0]], metadatas=[{"artifact_id": "7"}])
    monkeypatch.setattr(indexing, "download_artifact_bytes", lambda *_: b"")
    assert indexing.process_artifact(db, 7, COURSE, "notes.txt", "text", "stored") == 0
    db.rpc.assert_not_called()
    db.rpc.return_value.execute.side_effect = RuntimeError("rollback")
    monkeypatch.setattr(indexing, "download_artifact_bytes", lambda *_: b"Course retrieval. " * 12)
    with pytest.raises(RuntimeError, match="rollback"):
        indexing.process_artifact(db, 7, COURSE, "notes.txt", "text", "stored")
    assert store.get()["ids"] == ["11"]


def test_failed_embedding_leaves_searchable_sql(store, monkeypatch):
    db = MagicMock()
    db.rpc.return_value.execute.return_value.data = ["21"]
    monkeypatch.setattr(indexing, "download_artifact_bytes", lambda *_: b"Course retrieval. " * 12)

    def offline(*args):
        raise OSError("unavailable")

    monkeypatch.setattr(vectors, "embed", offline)
    assert indexing.process_artifact(db, 7, COURSE, "notes.txt", "text", "stored") == 1
    assert store.count() == 0
    db.rpc.assert_called_once()


def test_zero_files_short_circuit_all_backends(monkeypatch):
    db = MagicMock()
    monkeypatch.setattr(vectors, "collection", lambda *_: pytest.fail("empty scope"))
    assert dense_retrieve(db, COURSE, ["secret"], artifact_ids=[]) == []
    assert sparse_retrieve(db, COURSE, "secret", artifact_ids=[]) == []
    assert _db_fallback(db, COURSE, 4, []) == []
    assert catalog.get_course_chunks(db, COURSE, []) == ("", [])
    assert catalog.get_course_chunks_sampled(db, COURSE, []) == ("", [])
    assert db.mock_calls == []


def test_readers_discard_revoked_files_and_cite_only_text_used():
    db = table_with([{"id": 8, "file_name": "Used"}, {"id": 11, "file_name": "Over budget"}])
    chunks = [row(1, 7, "Revoked"), row(2, 8, "Live passages"), row(3, 11, "Extra")]
    text, sources = catalog._build_context_and_sources(db, COURSE, chunks, 4)
    assert text == "Live" and [s["artifact_id"] for s in sources] == [8]
    hits = [ChunkHit("1", "Revoked", 7, 0, 1.0), ChunkHit("2", "Allowed", 8, 0, 0.9)]
    assert [h["content"] for h in _enrich(db, COURSE, hits)] == ["Allowed"]
    calls = db.table.return_value.eq.call_args_list
    assert {call.args for call in calls} == {("status", "approved"), ("course_id", COURSE)}


@pytest.mark.parametrize("symbol", ["梯", "x"])
def test_unpunctuated_ocr_obeys_token_budget_and_keeps_tail(symbol):
    text = symbol * 17843
    chunks = chunk_pages("[Page 42]\n" + text)
    assert len(chunks) > 1
    assert all(page == 42 and _approx_tokens(chunk) <= 700 for chunk, page in chunks)
    assert "".join(part.split("\n", 1)[1] for part, _ in chunks) == text
