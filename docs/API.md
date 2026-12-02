# API Guide

> How to drive AI Workforce over HTTP: create a run, follow it live, resolve approvals, and use the knowledge, memory, policy, and evaluation endpoints.

**Part of:** [AI Workforce documentation](README.md) · **Base URL:** `http://127.0.0.1:8000` · **Last updated:** 2026-12-01

The server publishes OpenAPI at `/openapi.json`, interactive Swagger docs at `/docs`, and ReDoc at `/redoc`.

---

## Quick walkthrough (cURL)

```bash
# 1. Health
curl -s http://127.0.0.1:8000/health

# 2. Create and start a run
curl -s -X POST http://127.0.0.1:8000/api/runs \
  -H 'Content-Type: application/json' \
  --data @examples/sample_request.json

# 3. Inspect it (replace RUN_ID)
curl -s http://127.0.0.1:8000/api/runs/RUN_ID

# 4. Approve the waiting step (replace RUN_ID and STEP_ID)
curl -s -X POST http://127.0.0.1:8000/api/runs/RUN_ID/approval \
  -H 'Content-Type: application/json' \
  -d '{"step_id": "STEP_ID", "approved": true}'
```

If `AI_WORKFORCE_API_TOKEN` is set, add `-H "Authorization: Bearer $AI_WORKFORCE_API_TOKEN"` to every write request.

---

## Create and start a run

```http
POST /api/runs
Content-Type: application/json

{
  "objective": "Research the pilot and notify the sponsor",
  "context": {
    "sources": [{"title": "Pilot", "content": "91% of test cases passed."}],
    "expression": "1200 * 0.42",
    "send_message": true,
    "recipient": "sponsor@example.com"
  },
  "start": true
}
```

Returns **`202 Accepted`** with a queued run. Execution happens in a background task. Follow it over SSE (below) or poll the run resource.

Optional `context` fields include `collection_id` (knowledge base), `table` (for `data.analyze`), and task details (for `task.create`). The **New run** composer in the console shows every field.

## Inspect a run

```http
GET /api/runs/{run_id}
GET /api/runs/{run_id}/trace
```

The run resource contains:

- the objective, status, and context;
- the ordered plan, with validated arguments, risk, and outputs;
- the grounding review, execution counters, and error;
- the full event trace.

`/trace` returns the span tree with durations, tokens, and estimated cost.

Status is one of `queued`, `running`, `waiting_approval`, `completed`, `failed`, `rejected`, or `cancelled`.

## Follow a run live (SSE)

```http
GET /api/runs/{run_id}/stream     # events for one run
GET /api/stream                   # all events (one stream per browser tab)
```

Each event is a JSON object with `type` (for example `plan.created`, `step.completed`, `approval.requested`), `actor`, and `payload`.

## Resolve an approval

Find the plan step whose status is `waiting_approval` (or list them with `GET /api/approvals`), then send:

```http
POST /api/runs/{run_id}/approval
Content-Type: application/json

{"step_id": "step_...", "approved": true}
```

- **Approve:** the run resumes and the step executes once.
- **Reject:** the run becomes terminal `rejected` and the tool is never invoked.
- A wrong step, wrong state, or repeated decision returns **`409 Conflict`**. Exactly one decision is ever recorded.

## Endpoint reference

### Runs

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/runs` | Create (and optionally start) a run |
| `GET` | `/api/runs?limit=25` | Recent runs |
| `GET` | `/api/runs/{id}` | One run with plan, outputs, and events |
| `GET` | `/api/runs/{id}/trace` | Span trace |
| `GET` | `/api/runs/{id}/stream` | Live SSE stream for one run |
| `POST` | `/api/runs/{id}/start` | Start or resume a run (completed steps are skipped) |
| `POST` | `/api/runs/{id}/approval` | Approve or reject the waiting step |
| `POST` | `/api/runs/{id}/cancel` | Cooperative cancel before the next step |
| `POST` | `/api/runs/{id}/replay` | Re-run the same objective and context |
| `POST` | `/api/runs/{id}/feedback` | 👍/👎 feedback, which adjusts lesson ranking |
| `GET` | `/api/approvals` | Steps waiting for a human |

### Knowledge base

| Method | Path | Description |
|---|---|---|
| `GET` · `POST` | `/api/knowledge/collections` | List or create collections |
| `DELETE` | `/api/knowledge/collections/{id}` | Delete a collection |
| `GET` | `/api/knowledge/collections/{id}/documents` | List documents with guardrail risk |
| `POST` | `/api/knowledge/collections/{id}/documents` | Ingest a document (scanned, chunked, embedded) |
| `DELETE` | `/api/knowledge/documents/{id}` | Delete a document |
| `POST` | `/api/knowledge/collections/{id}/search` | Search with `bm25`, `dense`, or `hybrid` mode |
| `GET` · `POST` | `/api/knowledge/demos` · `/api/knowledge/demos/{key}` | List or load the case-study knowledge bases |

### Memory, policy, and guardrails

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/memory` | Stored lessons |
| `POST` | `/api/memory/search` | Recall lessons for an objective |
| `DELETE` | `/api/memory/{id}` | Delete a lesson |
| `GET` · `PUT` | `/api/policy` | Read or update the execution policy (versioned, validated) |
| `POST` | `/api/guardrails/scan` | Score text for injection, PII, and secrets |

### System and evaluation

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Liveness, version, provider, and model |
| `GET` | `/api/system` | Runtime configuration summary |
| `GET` | `/api/tools` | Tool registry with risk levels |
| `GET` | `/api/metrics` | Aggregate run metrics |
| `GET` | `/api/telemetry` | Token, cost, and latency aggregates |
| `GET` | `/metrics` | Prometheus text format |
| `GET` | `/api/evaluations` | Committed benchmark results |
| `GET` | `/api/cases` | Case studies and their examples |

## Error model

| Code | Meaning |
|---|---|
| `422` | Input validation failed (FastAPI standard response) |
| `401` | Missing or wrong bearer token (only when `AI_WORKFORCE_API_TOKEN` is set) |
| `404` | Run, collection, document, or lesson not found |
| `409` | Invalid state transition, such as approving the wrong step or deciding twice |

Tool errors are not HTTP errors. They become persisted step observations, and the planner may replan the remaining work up to twice within an 8-attempt budget. Runs that exhaust the budget end as `failed` with the error recorded.

## Before exposing the API

The API is designed for local use. Before any remote exposure, add TLS, OIDC/OAuth, per-tenant authorization, rate limits and token budgets, CORS restrictions, request size limits, and access controls on the audit log.
