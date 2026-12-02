# Architecture

> A one-page summary of how AI Workforce is built. For full detail (control loop, data model, threat model, ADRs) see the [System Design Guide](SYSTEM_DESIGN.md).

**Part of:** [AI Workforce documentation](README.md) · **Version:** 3.0.0 · **Last updated:** 2026-12-01

---

## Design goals

1. **Safety by construction.** No unauthorized side effect. Authority lives in code, not in prompts.
2. **Traceability.** Every run can be reconstructed from storage.
3. **Grounding.** Claims cite evidence, and citations are checked by code and by a judge.
4. **Adaptivity.** The planner chooses tools, recovers from failures, and uses past lessons.
5. **Reproducibility.** Everything runs offline with no API key and gives identical benchmark results.

"Agent" here means a bounded role in a workflow. It does not imply unlimited authority, recursive spawning, or unrestricted tool access.

## Components

```mermaid
flowchart TB
  subgraph Interfaces
    UI[React console<br/>11 pages · SSE]
    CLI[CLI · Python SDK]
    API[FastAPI REST + SSE]
  end
  subgraph Control
    ORCH[Orchestrator<br/>state machine · budgets · locks]
    MAN[Manager]
    PLAN[Planner · LLM]
    VALID[Validator · code]
    CRIT[Critic + semantic judge]
    POLICY[Policy engine]
  end
  subgraph Execution["Tool registry (6 tools)"]
    KNOW[knowledge.search]
    CALC[data.calculate]
    ANA[data.analyze]
    SYN[content.synthesize]
    MSG[app.message]
    TASK[task.create]
  end
  subgraph Intelligence
    RET[Hybrid retrieval<br/>BM25 + dense · RRF · MMR]
    KB[Knowledge base]
    GR[Guardrails<br/>injection · PII · secrets]
    LLM[Providers<br/>Demo · OpenAI-compatible]
  end
  subgraph Data
    SQL[(SQLite<br/>runs · steps · events · spans<br/>memories · knowledge · settings)]
    OUT[(Simulated outbox<br/>and task tracker)]
  end

  UI & CLI --> API --> ORCH
  ORCH --> MAN & PLAN & CRIT & POLICY
  PLAN --> VALID --> ORCH
  ORCH --> KNOW & CALC & ANA & SYN & MSG & TASK
  KNOW --> RET --> KB
  RET --> GR
  MSG & TASK --> GR --> OUT
  PLAN & SYN & CRIT -.-> LLM
  ORCH --> SQL
```

| Layer | Modules | Responsibility |
|---|---|---|
| Interface | `app.py`, `cli.py`, `sdk.py`, `web/` | HTTP and SSE, CLI, Python SDK, React console |
| Control | `orchestrator.py` | State machine, budgets, locks, cancellation, replanning, approval |
| Agents | `agents.py` | Manager, planner and validator, critic |
| Tools | `tools.py` | 6 registered tools with strict Pydantic argument schemas |
| Intelligence | `llm.py`, `retrieval.py`, `judge.py`, `knowledge.py` | Providers, hybrid RAG, semantic judge, knowledge base |
| Governance | `policy.py`, `guardrails.py` | Policy-as-code, injection/PII/secret scanning, redaction |
| Observability | `telemetry.py` | Spans, token and cost metering, Prometheus |
| Persistence | `db.py` | SQLite repository, migrations, atomic transitions |
| Evaluation | `evaluation.py` | 4 conditions × 2 datasets, scoring, rescoring |

## Run state machine

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running: atomic claim
  running --> waiting_approval: policy requires a human
  waiting_approval --> queued: approve (CAS on status)
  waiting_approval --> rejected: reject (terminal)
  running --> running: recoverable error → replan (≤ 2)
  running --> completed: all steps + review
  running --> failed: budget exhausted or unrecoverable error
  running --> cancelled: operator abort
  completed --> [*]
  rejected --> [*]
  failed --> [*]
  cancelled --> [*]
```

- **Terminal runs are immutable** through the public orchestration flow.
- **Completed steps are skipped on resume**, so a crash restarts at the next incomplete step.
- **Approval is a compare-and-swap** on run status, so concurrent approve and reject requests record exactly one decision.
- **Side effects are idempotent.** The outbox derives its key from `run_id:step_id` and publishes atomically, so a repeated call returns the original artifact.

## Tool contract

Every tool has a unique name, a declared risk, a strict argument schema, and JSON-serializable output. **A tool cannot choose its own authority, and neither can the model.** The validator copies risk from the registry and rejects any plan that uses an unknown tool, invalid arguments, ungrounded calculator operands, or a recipient other than the one the user supplied.

| Tool | What it does | Side effect | Risk |
|---|---|---|---|
| `knowledge.search` | Hybrid search over pasted sources and the knowledge base; quarantines injected passages | None | Low |
| `data.calculate` | Evaluates an allowlisted arithmetic AST (no code execution) | None | Low |
| `data.analyze` | Descriptive table statistics: count, mean, median, min, max, stdev, growth | None | Low |
| `content.synthesize` | Writes a cited brief (extractive, or abstractive then verified) | None | Low |
| `task.create` | Creates a task in the simulated tracker | Local file | Medium (policy-gated) |
| `app.message` | Writes a message to the simulated outbox | Local file | **High** (always gated) |

## Data model

| Table | Purpose | Notable fields |
|---|---|---|
| `runs` | Objective and lifecycle | status, context, result, error, timestamps |
| `steps` | Ordered plan | agent, tool, validated arguments, risk, status, output |
| `events` | Append-only audit trail | type, actor, JSON payload, timestamp |
| `spans` | Trace waterfall | name, parent, duration, tokens, cost |
| `memories` | Cross-run lessons | lesson, quality score, source run, pins, recall count |
| `collections` · `documents` · `chunks` | Knowledge base | text, embeddings, guardrail risk score |
| `feedback` · `settings` | 👍/👎 and runtime policy | — |

## Self-improvement loop

"Self-improving" is implemented as **bounded episodic memory**:

1. After a run, the critic scores it and writes a reflection grounded in the actual claims and side effects.
2. It stores a lesson with its source run, quality score, and timestamp.
3. For a new objective, the manager recalls the top 3 lessons, ranked by BM25 relevance × quality × recency (14-day half-life). Pins and 👍/👎 feedback adjust the ranking.
4. Lessons are **advisory**. They are given to the planner as context and can never change tools, risk, policy, or code.

This loop is reversible and auditable. It avoids autonomous prompt or code changes, reward hacking, and silent policy drift.

## Failure handling

| Failure | Recovery |
|---|---|
| Invalid plan | One repair prompt, then a deterministic fallback plan |
| Tool error | Observation recorded, then the remaining steps are replanned (≤ 2, within 8 attempts) |
| Unsupported claim | One writer revision, then unsupported claims are pruned |
| Provider timeout or 5xx | 3 attempts with exponential backoff; the run stays resumable |
| Policy violation | Run fails safely and nothing is sent |
| Process crash | `POST /api/runs/{id}/start` resumes and skips completed steps |

## Scaling path

1. Replace in-process background tasks with a durable queue and leased workers.
2. Migrate SQLite to PostgreSQL with optimistic concurrency.
3. Add OIDC, tenant IDs, RBAC, encrypted secrets, and per-tool scopes.
4. Replace the simulated outbox with authenticated connectors behind a transactional outbox, rate limits, and dead-letter queues.
5. Export spans to OpenTelemetry and add cost alerts and evaluation sampling.
