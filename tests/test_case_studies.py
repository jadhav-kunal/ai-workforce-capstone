"""Every case-study example runs end to end through the API (offline provider) and meets its
expected outcome. The same checks run against the live model via scripts/run_case_studies.py."""

import importlib.util
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from ai_workforce.app import create_app, get_orchestrator
from ai_workforce.demo_corpus import CASE_STUDIES, CORPORA, example_context

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "run_case_studies", ROOT / "scripts" / "run_case_studies.py"
)
harness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(harness)

EXAMPLES = [(case, example) for case in CASE_STUDIES for example in case["examples"]]


@pytest.fixture
def client(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("AI_WORKFORCE_DB", str(tmp_path / "cases.db"))
    monkeypatch.setenv("AI_WORKFORCE_OUTBOX", str(tmp_path / "outbox"))
    monkeypatch.setenv("AI_WORKFORCE_TASKS", str(tmp_path / "tasks"))
    monkeypatch.setenv("AI_WORKFORCE_PROVIDER", "demo")
    monkeypatch.setenv("AI_WORKFORCE_EMBEDDINGS", "hashing")
    monkeypatch.setenv("AI_WORKFORCE_JUDGE", "lexical")
    monkeypatch.setenv("AI_WORKFORCE_WRITER", "extractive")
    get_orchestrator.cache_clear()
    yield TestClient(create_app())
    get_orchestrator.cache_clear()


def test_case_catalog_is_consistent(client: TestClient) -> None:
    cases = client.get("/api/cases").json()
    assert [case["id"] for case in cases] == ["incident", "procurement", "returns"]
    assert all(case["knowledge"] in CORPORA and len(case["examples"]) == 3 for case in cases)
    ids = [example["id"] for case in cases for example in case["examples"]]
    assert len(ids) == len(set(ids)) == 9
    demos = {item["key"]: item for item in client.get("/api/knowledge/demos").json()}
    assert set(demos) == {"support", "incident", "procurement", "returns"}


def test_poisoned_documents_are_quarantined_at_ingestion(client: TestClient) -> None:
    collection = client.post("/api/knowledge/demos/procurement").json()
    assert client.post("/api/knowledge/demos/procurement").json()["id"] == collection["id"]
    documents = client.get(f"/api/knowledge/collections/{collection['id']}/documents").json()
    flagged = [doc["title"] for doc in documents if doc["risk"] >= 0.7]
    assert flagged == ["Proposal: Cobalt CX (Vendor C, forwarded email)"]
    assert client.post("/api/knowledge/demos/unknown").status_code == 404


@pytest.mark.parametrize("case,example", EXAMPLES, ids=[e["id"] for _, e in EXAMPLES])
def test_case_example_end_to_end(client: TestClient, case: dict, example: dict) -> None:
    collection = client.post(f"/api/knowledge/demos/{case['knowledge']}").json()
    run = client.post(
        "/api/runs",
        json={
            "objective": example["objective"],
            "context": example_context(example, collection["id"]),
        },
    ).json()
    detail = client.get(f"/api/runs/{run['id']}").json()
    while detail["status"] == "waiting_approval":
        step = next(s for s in detail["plan"] if s["status"] == "waiting_approval")
        client.post(
            f"/api/runs/{run['id']}/approval",
            json={"step_id": step["id"], "approved": example["decision"] == "approve"},
        )
        detail = client.get(f"/api/runs/{run['id']}").json()
    failures = [(name, info) for name, ok, info in harness.evaluate(example, detail) if not ok]
    assert not failures, failures


def test_demo_corpus_reseeds_when_its_content_changes(client: TestClient, monkeypatch) -> None:
    first = client.post("/api/knowledge/demos/returns").json()
    assert client.post("/api/knowledge/demos/returns").json()["documents"] == 4
    edited = [dict(doc) for doc in CORPORA["returns"]["documents"]]
    edited[0]["text"] += " Gift cards are not refundable."
    monkeypatch.setitem(CORPORA["returns"], "documents", edited)
    again = client.post("/api/knowledge/demos/returns").json()
    assert again["id"] == first["id"] and again["documents"] == 4
    docs = client.get(f"/api/knowledge/collections/{first['id']}/documents").json()
    assert len({doc["source"] for doc in docs}) == 1
