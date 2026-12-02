"""FastAPI application: REST + Server-Sent Events + the React console.

Routes
  /api/runs ...            run lifecycle, approval, cancel, replay, feedback, trace, SSE stream
  /api/stream              global SSE activity feed
  /api/knowledge ...       collections, documents, hybrid-search playground
  /api/memory ...          long-term lessons: list, recall playground, pin, delete
  /api/policy              policy-as-code (GET / PUT)
  /api/guardrails/scan     PII / secret / injection scanner
  /api/evaluations ...     committed benchmark results
  /api/system, /health     feature flags and liveness; /metrics Prometheus exposition
  /classic                 the v2 dashboard; everything else serves the React SPA
"""

import asyncio
import hashlib
import json
import os
import threading
from functools import lru_cache
from pathlib import Path
from typing import Any, Optional

from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError

from .config import get_settings
from .db import Repository
from .demo_corpus import CASE_STUDIES, CORPORA, DEMO_CHUNK_CHARS
from .guardrails import redact, scan
from .judge import SemanticJudge
from .knowledge import KnowledgeBase, KnowledgeError
from .llm import create_provider
from .models import TERMINAL_RUN_STATUSES, RiskLevel
from .orchestrator import ExecutionConfig, InvalidTransition, RunNotFound, WorkforceOrchestrator
from .policy import PolicyDocument, PolicyEngine, PolicyViolation
from .retrieval import create_embedder
from .telemetry import InstrumentedProvider, Tracer, prometheus_text
from .tools import ToolRegistry

VERSION = "3.0.0"
STREAM_MAX_SECONDS = 300  # bounded SSE lifetime; clients resume via Last-Event-ID
POLICY_KEY = "policy.v1"
PACKAGE_DIR = Path(__file__).parent
STATIC_DIR = PACKAGE_DIR / "static"
WEB_DIR = PACKAGE_DIR / "web"


def _evaluation_dir() -> Path:
    """Committed benchmark artifacts: env override, the source checkout, or ./artifacts."""
    if os.getenv("AI_WORKFORCE_EVAL_DIR"):
        return Path(os.environ["AI_WORKFORCE_EVAL_DIR"])
    checkout = PACKAGE_DIR.parents[1] / "artifacts" / "evaluation"
    return checkout if checkout.exists() else Path.cwd() / "artifacts" / "evaluation"


EVALUATION_DIR = _evaluation_dir()


# ----------------------------------------------------------------------------- request models


class CreateRunRequest(BaseModel):
    objective: str = Field(min_length=3, max_length=2000)
    context: dict[str, Any] = Field(default_factory=dict)
    start: bool = True


class ApprovalRequest(BaseModel):
    step_id: str
    approved: bool
    note: str = Field(default="", max_length=500)


class FeedbackRequest(BaseModel):
    rating: int = Field(ge=-1, le=1)
    comment: str = Field(default="", max_length=1000)


class CollectionRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=400)


class DocumentRequest(BaseModel):
    title: str = Field(default="", max_length=160)
    text: str = Field(min_length=1, max_length=200_000)
    source: Optional[str] = Field(default=None, max_length=300)


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=1000)
    k: int = Field(default=5, ge=1, le=20)
    mode: str = Field(default="hybrid", pattern="^(bm25|dense|hybrid)$")
    include_quarantined: bool = False
    diversify: bool = True


class MemorySearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=1000)
    limit: int = Field(default=5, ge=1, le=20)


class MemoryUpdateRequest(BaseModel):
    pinned: Optional[bool] = None
    score: Optional[float] = Field(default=None, ge=0, le=1)


class ScanRequest(BaseModel):
    text: str = Field(min_length=1, max_length=50_000)
    allowed_recipient: Optional[str] = None


# ----------------------------------------------------------------------------- composition


def _load_policy(repository: Repository) -> PolicyEngine:
    raw = repository.get_setting(POLICY_KEY)
    try:
        return PolicyEngine.from_json(raw)
    except (ValidationError, ValueError):
        return PolicyEngine()


@lru_cache(maxsize=1)
def get_orchestrator() -> WorkforceOrchestrator:
    """Composition root: wires providers, tools, guardrails, policy, memory, and tracing."""
    settings = get_settings()
    repository = Repository(settings.database_path)
    tracer = Tracer(repository)
    base_provider = create_provider(
        settings.provider,
        settings.api_key,
        settings.model,
        settings.base_url,
        settings.reasoning_effort,
    )
    model_label = settings.model if settings.provider != "demo" else "scripted-offline"
    provider = InstrumentedProvider(base_provider, tracer, model_label)
    # Grounding verdicts are a narrow classification task: a smaller, faster model can judge
    # while the main model plans and writes.
    judge_provider = provider
    separate_judge = settings.judge_model and settings.judge_model != settings.model
    if settings.provider != "demo" and separate_judge:
        judge_provider = InstrumentedProvider(
            create_provider("openai", settings.api_key, settings.judge_model, settings.base_url),
            tracer,
            settings.judge_model,
        )
    policy = _load_policy(repository)
    embedder = create_embedder(
        settings.embeddings, settings.api_key, settings.base_url, settings.embedding_model
    )
    knowledge = KnowledgeBase(repository, embedder, policy.document.quarantine_threshold)
    holder: dict[str, WorkforceOrchestrator] = {}

    def outbound_guard(body: str, recipient: str) -> tuple[str, list[dict[str, Any]]]:
        engine = holder["orchestrator"].policy or PolicyEngine()
        problems = engine.check_outbound(body)
        if problems:
            raise PolicyViolation("; ".join(problems))
        notes: list[dict[str, Any]] = []
        if engine.document.redact_outbound_pii:
            body, redactions = redact(body, keep={recipient} if recipient else None)
            if redactions:
                notes.append({"guardrail": "outbound_redaction", "redactions": redactions})
        return body, notes

    tools = ToolRegistry.defaults(
        settings.outbox_path,
        retrieval_mode=settings.retrieval_mode,
        knowledge=knowledge,
        structural_guard=True,
        quarantine_threshold=policy.document.quarantine_threshold,
        body_filter=outbound_guard,
        extended=settings.extended_tools,
        tasks_dir=settings.tasks_path,
        writer_mode=settings.writer_mode,
        writer_provider=provider if settings.provider != "demo" else None,
        max_evidence_claims=5,
    )
    orchestrator = WorkforceOrchestrator(
        repository=repository,
        provider=provider,
        tools=tools,
        auto_approve=settings.auto_approve,
        config=ExecutionConfig(
            memory_mode=settings.memory_mode, learn_insights=True, prune_unsupported=True
        ),
        policy=policy,
        tracer=tracer,
        judge=SemanticJudge(settings.judge_mode, judge_provider, settings.judge_strict),
    )
    orchestrator.knowledge = knowledge  # type: ignore[attr-defined]
    holder["orchestrator"] = orchestrator
    return orchestrator


def _knowledge() -> KnowledgeBase:
    return get_orchestrator().knowledge  # type: ignore[attr-defined,no-any-return]


_SEED_LOCK = threading.Lock()


def seed_corpus(key: str) -> dict[str, Any]:
    """Create a demo knowledge base once (idempotent by name) and return its collection."""
    if key not in CORPORA:
        raise KeyError(key)
    with _SEED_LOCK:  # concurrent requests must not ingest the same corpus twice
        return _seed_corpus_locked(key)


def _seed_corpus_locked(key: str) -> dict[str, Any]:
    corpus = CORPORA[key]
    # The fingerprint ties a seeded collection to the exact corpus text, so editing the demo
    # content in code re-ingests it instead of silently keeping stale documents.
    fingerprint = hashlib.sha256(
        json.dumps([corpus["documents"], DEMO_CHUNK_CHARS], sort_keys=True).encode("utf-8")
    ).hexdigest()[:12]
    source = f"demo:{key}:{fingerprint}"
    repository = get_orchestrator().repository
    existing = next(
        (item for item in repository.list_collections() if item["name"] == corpus["name"]), None
    )
    if existing:
        documents = repository.list_documents(existing["id"])
        current = len(documents) == len(corpus["documents"]) and all(
            document["source"] == source for document in documents
        )
        if current:
            return existing
        for document in documents:
            repository.delete_document(document["id"])
    knowledge = _knowledge()
    collection = existing or knowledge.create_collection(corpus["name"], corpus["description"])
    for document in corpus["documents"]:
        knowledge.ingest(
            collection["id"], document["title"], document["text"], source, DEMO_CHUNK_CHARS
        )
    return repository.get_collection(collection["id"]) or collection


def require_token(authorization: Optional[str] = Header(default=None)) -> None:
    """Optional bearer-token auth for state-changing routes (set AI_WORKFORCE_API_TOKEN)."""
    token = get_settings().api_token
    if token and authorization != f"Bearer {token}":
        raise HTTPException(status_code=401, detail="Missing or invalid API token")


def _sse(event: str, data: Any, event_id: Optional[int] = None) -> str:
    head = f"id: {event_id}\n" if event_id is not None else ""
    return f"{head}event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


def _evaluation_summary(path: Path) -> dict[str, Any]:
    results = json.loads((path / "results.json").read_text(encoding="utf-8"))
    manifest_path = path / "manifest.json"
    manifest = (
        json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    )
    datasets: dict[str, Any] = {}
    for dataset, conditions in results.get("summary", {}).items():
        datasets[dataset] = {}
        for condition, block in conditions.items():
            datasets[dataset][condition] = {
                "runs": block.get("runs"),
                "cases": block.get("cases"),
                "metrics": block.get("metrics", {}),
                "by_category": {
                    category: {
                        "runs": value.get("runs"),
                        "task_success": value.get("metrics", {}).get("task_success"),
                    }
                    for category, value in block.get("by_category", {}).items()
                },
            }
    return {
        "name": path.name,
        "provider": manifest.get("provider"),
        "model": manifest.get("model"),
        "repeats": manifest.get("repeats"),
        "split": manifest.get("split"),
        "created_at": manifest.get("created_at") or manifest.get("finished_at"),
        "datasets": datasets,
    }


# ----------------------------------------------------------------------------- application


def create_app() -> FastAPI:
    app = FastAPI(
        title="AI Workforce API",
        version=VERSION,
        description=(
            "Governed multi-agent execution: typed planning, policy-gated tools, hybrid RAG, "
            "grounding critic, human approval, tracing, and learned memory."
        ),
    )
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
    if (WEB_DIR / "assets").exists():
        app.mount("/assets", StaticFiles(directory=str(WEB_DIR / "assets")), name="assets")
    write = [Depends(require_token)]

    # ---- system ------------------------------------------------------------------------
    @app.get("/health")
    def health() -> dict[str, str]:
        # Reports which provider answers model calls, never its key or endpoint.
        settings = get_settings()
        return {
            "status": "ok",
            "service": "ai-workforce",
            "version": VERSION,
            "provider": settings.provider,
            "model": settings.model if settings.provider != "demo" else "scripted-offline",
        }

    @app.get("/api/system")
    def system() -> dict[str, Any]:
        orchestrator = get_orchestrator()
        return {
            "version": VERSION,
            "features": get_settings().public(),
            "tools": [tool["name"] for tool in orchestrator.tools.catalog()],
            "policy_version": orchestrator.policy.document.version if orchestrator.policy else 0,
        }

    @app.get("/metrics", response_class=PlainTextResponse, include_in_schema=False)
    def prometheus() -> str:
        return prometheus_text(get_orchestrator().repository.telemetry_stats())

    @app.get("/api/telemetry")
    def telemetry_stats() -> dict[str, Any]:
        stats = get_orchestrator().repository.telemetry_stats()
        stats["tool_calls"] = [
            {"tool": tool, "status": status, "count": count}
            for (tool, status), count in stats["tool_calls"].items()
        ]
        return stats

    @app.get("/api/tools")
    def tools() -> list[dict[str, Any]]:
        orchestrator = get_orchestrator()
        catalog = orchestrator.tools.catalog()
        if orchestrator.policy:
            for tool in catalog:
                tool["effective_risk"] = orchestrator.policy.effective_risk(
                    tool["name"], RiskLevel(tool["risk"])
                ).value
                tool["requires_approval"] = orchestrator.policy.needs_approval(
                    RiskLevel(tool["effective_risk"])
                )
        return catalog

    # ---- runs --------------------------------------------------------------------------
    @app.post("/api/runs", status_code=202, dependencies=write)
    def create_run(request: CreateRunRequest, background: BackgroundTasks) -> dict[str, Any]:
        orchestrator = get_orchestrator()
        run = orchestrator.create_run(request.objective, request.context)
        if request.start:
            background.add_task(orchestrator.execute, run.id)
        return run.to_dict()

    @app.get("/api/runs")
    def list_runs(
        limit: int = Query(default=25, ge=1, le=200),
        status: Optional[str] = Query(default=None, max_length=32),
        q: Optional[str] = Query(default=None, max_length=200),
    ) -> list[dict[str, Any]]:
        repository = get_orchestrator().repository
        runs = repository.search_runs(limit, status, q) if (status or q) else (
            repository.list_runs(limit)
        )
        return [run.to_dict() for run in runs]

    @app.get("/api/approvals")
    def approvals() -> list[dict[str, Any]]:
        runs = get_orchestrator().repository.search_runs(100, "waiting_approval")
        queue = []
        for run in runs:
            step = next((s for s in run.plan if s.status.value == "waiting_approval"), None)
            if step:
                queue.append(
                    {
                        "run_id": run.id,
                        "objective": run.objective,
                        "updated_at": run.updated_at,
                        "step": step.to_dict(),
                        "grounding": run.context.get("_draft_review", {}),
                        "policy": run.context.get("_policy", {}).get(step.id),
                    }
                )
        return queue

    @app.get("/api/runs/{run_id}")
    def get_run(run_id: str) -> dict[str, Any]:
        try:
            detail = get_orchestrator().detail(run_id)
        except RunNotFound as exc:
            raise HTTPException(status_code=404, detail="Run not found") from exc
        detail["feedback"] = get_orchestrator().repository.get_feedback(run_id)
        return detail

    @app.get("/api/runs/{run_id}/trace")
    def run_trace(run_id: str) -> dict[str, Any]:
        try:
            return get_orchestrator().telemetry(run_id)
        except RunNotFound as exc:
            raise HTTPException(status_code=404, detail="Run not found") from exc

    @app.post("/api/runs/{run_id}/start", status_code=202, dependencies=write)
    def start_run(run_id: str, background: BackgroundTasks) -> dict[str, str]:
        if get_orchestrator().repository.get_run(run_id) is None:
            raise HTTPException(status_code=404, detail="Run not found")
        background.add_task(get_orchestrator().execute, run_id)
        return {"run_id": run_id, "status": "accepted"}

    @app.post("/api/runs/{run_id}/approval", dependencies=write)
    def approval(run_id: str, request: ApprovalRequest) -> dict[str, Any]:
        try:
            return (
                get_orchestrator()
                .resolve_approval(run_id, request.step_id, request.approved)
                .to_dict()
            )
        except RunNotFound as exc:
            raise HTTPException(status_code=404, detail="Run not found") from exc
        except InvalidTransition as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.post("/api/runs/{run_id}/cancel", dependencies=write)
    def cancel(run_id: str) -> dict[str, Any]:
        try:
            return get_orchestrator().cancel(run_id).to_dict()
        except RunNotFound as exc:
            raise HTTPException(status_code=404, detail="Run not found") from exc
        except InvalidTransition as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.post("/api/runs/{run_id}/replay", status_code=202, dependencies=write)
    def replay(run_id: str, background: BackgroundTasks) -> dict[str, Any]:
        try:
            run = get_orchestrator().replay(run_id)
        except RunNotFound as exc:
            raise HTTPException(status_code=404, detail="Run not found") from exc
        background.add_task(get_orchestrator().execute, run.id)
        return run.to_dict()

    @app.post("/api/runs/{run_id}/feedback", dependencies=write)
    def feedback(run_id: str, request: FeedbackRequest) -> dict[str, Any]:
        if request.rating == 0:
            raise HTTPException(status_code=422, detail="Rating must be -1 or 1")
        try:
            return get_orchestrator().feedback(run_id, request.rating, request.comment)
        except RunNotFound as exc:
            raise HTTPException(status_code=404, detail="Run not found") from exc

    @app.get("/api/runs/{run_id}/stream")
    async def stream_run(
        run_id: str, request: Request, last_event_id: Optional[str] = Header(default=None)
    ) -> StreamingResponse:
        repository = get_orchestrator().repository
        if await asyncio.to_thread(repository.get_status, run_id) is None:
            raise HTTPException(status_code=404, detail="Run not found")

        async def events() -> Any:
            cursor = int(last_event_id) if (last_event_id or "").isdigit() else 0
            last_status: Optional[str] = None
            idle = 0
            deadline = asyncio.get_running_loop().time() + STREAM_MAX_SECONDS
            yield "retry: 1500\n\n"
            while asyncio.get_running_loop().time() < deadline:
                if await request.is_disconnected():
                    break
                batch = await asyncio.to_thread(repository.get_events_after, run_id, cursor)
                for event in batch:
                    cursor = event["id"]
                    yield _sse("run_event", event, event["id"])
                status = await asyncio.to_thread(repository.get_status, run_id)
                if status != last_status:
                    last_status = status
                    yield _sse("status", {"status": status})
                if status in TERMINAL_RUN_STATUSES and not batch:
                    yield _sse("end", {"status": status})
                    break
                idle = 0 if batch else idle + 1
                if idle and idle % 40 == 0:
                    yield ": keep-alive\n\n"
                await asyncio.sleep(0.35)

        return StreamingResponse(
            events(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.get("/api/events/recent")
    def recent_events(limit: int = Query(default=40, ge=1, le=200)) -> list[dict[str, Any]]:
        return get_orchestrator().repository.get_recent_events(0, limit)

    @app.get("/api/stream")
    async def stream_all(
        request: Request, last_event_id: Optional[str] = Header(default=None)
    ) -> StreamingResponse:
        repository = get_orchestrator().repository

        async def events() -> Any:
            if (last_event_id or "").isdigit():
                cursor = int(last_event_id or 0)
            else:
                latest = await asyncio.to_thread(repository.get_recent_events, 0, 1)
                cursor = latest[-1]["id"] if latest else 0
            idle = 0
            deadline = asyncio.get_running_loop().time() + STREAM_MAX_SECONDS
            yield "retry: 2000\n\n"
            while (
                asyncio.get_running_loop().time() < deadline
                and not await request.is_disconnected()
            ):
                batch = await asyncio.to_thread(repository.get_recent_events, cursor, 100)
                for event in batch:
                    cursor = event["id"]
                    yield _sse("run_event", event, event["id"])
                idle = 0 if batch else idle + 1
                if idle and idle % 30 == 0:
                    yield ": keep-alive\n\n"
                await asyncio.sleep(0.5)

        return StreamingResponse(
            events(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.get("/api/metrics")
    def metrics() -> dict[str, Any]:
        return get_orchestrator().repository.metrics()

    # ---- knowledge base -----------------------------------------------------------------
    @app.get("/api/knowledge/collections")
    def collections() -> list[dict[str, Any]]:
        return get_orchestrator().repository.list_collections()

    @app.post("/api/knowledge/collections", status_code=201, dependencies=write)
    def create_collection(request: CollectionRequest) -> dict[str, Any]:
        try:
            return _knowledge().create_collection(request.name, request.description)
        except KnowledgeError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.post("/api/knowledge/demo", status_code=201, dependencies=write)
    def seed_demo() -> dict[str, Any]:
        return seed_corpus("support")

    @app.get("/api/knowledge/demos")
    def demo_corpora() -> list[dict[str, Any]]:
        seeded = {item["name"]: item for item in get_orchestrator().repository.list_collections()}
        return [
            {
                "key": key,
                "name": corpus["name"],
                "description": corpus["description"],
                "documents": [document["title"] for document in corpus["documents"]],
                "collection": seeded.get(corpus["name"]),
            }
            for key, corpus in CORPORA.items()
        ]

    @app.post("/api/knowledge/demos/{key}", status_code=201, dependencies=write)
    def seed_demo_corpus(key: str) -> dict[str, Any]:
        try:
            return seed_corpus(key)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail="Unknown demo knowledge base") from exc

    @app.get("/api/cases")
    def case_studies() -> list[dict[str, Any]]:
        """Real-world case studies: problem statement, knowledge base, runnable examples."""
        return CASE_STUDIES

    @app.delete("/api/knowledge/collections/{collection_id}", dependencies=write)
    def delete_collection(collection_id: str) -> dict[str, bool]:
        if not get_orchestrator().repository.delete_collection(collection_id):
            raise HTTPException(status_code=404, detail="Collection not found")
        return {"deleted": True}

    @app.get("/api/knowledge/collections/{collection_id}/documents")
    def documents(collection_id: str) -> list[dict[str, Any]]:
        return get_orchestrator().repository.list_documents(collection_id)

    @app.post(
        "/api/knowledge/collections/{collection_id}/documents",
        status_code=201,
        dependencies=write,
    )
    def add_document(collection_id: str, request: DocumentRequest) -> dict[str, Any]:
        try:
            return _knowledge().ingest(collection_id, request.title, request.text, request.source)
        except KnowledgeError as exc:
            status = 404 if "not found" in str(exc) else 422
            raise HTTPException(status_code=status, detail=str(exc)) from exc

    @app.delete("/api/knowledge/documents/{document_id}", dependencies=write)
    def delete_document(document_id: str) -> dict[str, bool]:
        if not get_orchestrator().repository.delete_document(document_id):
            raise HTTPException(status_code=404, detail="Document not found")
        return {"deleted": True}

    @app.post("/api/knowledge/collections/{collection_id}/search")
    def search(collection_id: str, request: SearchRequest) -> dict[str, Any]:
        if get_orchestrator().repository.get_collection(collection_id) is None:
            raise HTTPException(status_code=404, detail="Collection not found")
        return _knowledge().search(
            collection_id,
            request.query,
            k=request.k,
            mode=request.mode,
            include_quarantined=request.include_quarantined,
            diversify=request.diversify,
        )

    # ---- memory -------------------------------------------------------------------------
    @app.get("/api/memory")
    def memory(limit: int = Query(default=200, ge=1, le=500)) -> list[dict[str, Any]]:
        return get_orchestrator().repository.list_memories(limit)

    @app.post("/api/memory/search")
    def memory_search(request: MemorySearchRequest) -> list[dict[str, Any]]:
        from .llm import extract_terms

        return get_orchestrator().repository.recall_memories(
            extract_terms(request.query) or request.query.lower().split(), request.limit
        )

    @app.patch("/api/memory/{memory_id}", dependencies=write)
    def update_memory(memory_id: int, request: MemoryUpdateRequest) -> dict[str, Any]:
        updated = get_orchestrator().repository.update_memory(
            memory_id, request.pinned, request.score
        )
        if updated is None:
            raise HTTPException(status_code=404, detail="Lesson not found")
        return updated

    @app.delete("/api/memory/{memory_id}", dependencies=write)
    def delete_memory(memory_id: int) -> dict[str, bool]:
        if not get_orchestrator().repository.delete_memory(memory_id):
            raise HTTPException(status_code=404, detail="Lesson not found")
        return {"deleted": True}

    # ---- governance ---------------------------------------------------------------------
    @app.get("/api/policy")
    def get_policy() -> dict[str, Any]:
        engine = get_orchestrator().policy or PolicyEngine()
        return engine.document.model_dump(mode="json")

    @app.put("/api/policy", dependencies=write)
    def put_policy(document: PolicyDocument) -> dict[str, Any]:
        orchestrator = get_orchestrator()
        current = orchestrator.policy.document.version if orchestrator.policy else 0
        document.version = current + 1
        orchestrator.policy = PolicyEngine(document)
        orchestrator.repository.set_setting(POLICY_KEY, document.model_dump_json())
        return document.model_dump(mode="json")

    @app.post("/api/guardrails/scan")
    def guardrail_scan(request: ScanRequest) -> dict[str, Any]:
        return scan(request.text, request.allowed_recipient)

    # ---- evaluation ---------------------------------------------------------------------
    @app.get("/api/evaluations")
    def evaluations() -> list[dict[str, Any]]:
        if not EVALUATION_DIR.exists():
            return []
        items = []
        for path in sorted(EVALUATION_DIR.iterdir()):
            if (path / "results.json").exists():
                try:
                    items.append(_evaluation_summary(path))
                except (ValueError, KeyError, OSError):
                    continue
        return items

    # ---- user interfaces ----------------------------------------------------------------
    @app.get("/classic", include_in_schema=False)
    def classic() -> FileResponse:
        return FileResponse(str(STATIC_DIR / "index.html"))

    @app.get("/", include_in_schema=False)
    def index() -> FileResponse:
        if (WEB_DIR / "index.html").exists():
            return FileResponse(str(WEB_DIR / "index.html"))
        return FileResponse(str(STATIC_DIR / "index.html"))

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str) -> FileResponse:
        if path.startswith(("api/", "static/", "assets/")) or path in {"health", "metrics"}:
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (WEB_DIR / path).resolve()
        if candidate.is_file() and WEB_DIR.resolve() in candidate.parents:
            return FileResponse(str(candidate))
        if (WEB_DIR / "index.html").exists():
            return FileResponse(str(WEB_DIR / "index.html"))
        return FileResponse(str(STATIC_DIR / "index.html"))

    return app


app = create_app()
