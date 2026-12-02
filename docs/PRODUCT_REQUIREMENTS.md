# Product Requirements Document

> Who AI Workforce is for, what it must do, and how we know it succeeded.

**Part of:** [AI Workforce documentation](README.md) · **Status:** All "Must" requirements implemented (v3.0.0) · **Last updated:** 2026-12-01

---

## Product statement

AI Workforce lets a user delegate a business outcome to a governed team of software agents. The system decomposes the outcome, invokes bounded tools, exposes its work, requests approval for consequential actions, and learns a reusable lesson from the result.

## Problem

Most agent demos optimize for an impressive single response. Teams adopting agents instead need repeatability, inspectability, safe access to tools, and a way to improve future runs. The capstone tests whether these controls can coexist in a small system that a reviewer can run locally.

## Users

- **Operator:** delegates work and resolves approvals.
- **Team lead:** examines outcomes, failure rate, and saved lessons.
- **Developer:** adds tools/providers and uses the SDK or API.
- **Auditor/evaluator:** reconstructs who did what and why.

## Jobs to be done

1. When I have a research-and-action task, I want to describe the outcome once and receive an execution plan.
2. When an agent attempts an external action, I want it to stop until I approve or reject the exact step.
3. When a run finishes or fails, I want enough evidence to reconstruct the sequence.
4. When I repeat related work, I want the system to reuse lessons without silently changing its authority.

## Functional requirements

| ID | Requirement | Acceptance criterion | Priority | Status |
|---|---|---|:---:|:---:|
| FR-01 | Accept a natural-language objective through UI, CLI, SDK, and API | A valid objective creates a durable run ID | Must | ✅ |
| FR-02 | Produce a role- and tool-specific plan | Every step records agent, tool, instruction, risk, and status | Must | ✅ |
| FR-03 | Execute bounded tools | Search, calculation, analysis, synthesis, task, and messaging tools return structured output | Must | ✅ |
| FR-04 | Gate consequential actions | Runs pause before `app.message` (and `task.create` under default policy) and emit `approval.requested` | Must | ✅ |
| FR-05 | Resume or reject safely | Approval completes once; rejection executes no side effect | Must | ✅ |
| FR-06 | Store a complete event trace | Run, plan, step, approval, completion and failure events are queryable | Must | ✅ |
| FR-07 | Learn from a run | Critic writes one scored lesson after completion | Must | ✅ |
| FR-08 | Retrieve relevant lessons | Planner context includes the top-3 lessons by relevance × quality × recency | Should | ✅ |
| FR-09 | Work without a model key | Demo provider passes all acceptance tests offline | Must | ✅ |
| FR-10 | Support a live compatible model | Configuration selects an OpenAI-compatible endpoint (ASU Voyager used for final results) | Should | ✅ |
| FR-11 | Report operations metrics | UI and API show totals, success rate, approvals waiting, lessons, tokens, and latency | Should | ✅ |
| FR-12 | Verify grounding before acting | Every claim cites a passage; numbers match their sources; unsupported claims are revised or pruned | Must | ✅ |
| FR-13 | Resist prompt injection | Injected passages are quarantined; the recipient cannot be changed by sources | Must | ✅ |
| FR-14 | Persistent knowledge base | Documents can be ingested, guardrail-scored, chunked, and searched with hybrid retrieval | Should | ✅ |
| FR-15 | Runtime policy | Operators can edit the approval threshold, recipient allowlist, redaction, and per-tool risk (raise only) | Should | ✅ |
| FR-16 | Live observability | Run state streams over SSE; every run has a span trace with tokens and cost | Should | ✅ |
| FR-17 | Reproducible evaluation | One command compares the system with baselines on versioned datasets and saves raw traces | Must | ✅ |

## Non-functional requirements

- **Safety:** external writes are denied by default until an explicit decision.
- **Reliability:** state persists across process restarts; repeated execution skips completed steps.
- **Performance:** a demo-mode, no-message run completes locally in under two seconds on a typical laptop.
- **Accessibility:** dashboard uses semantic controls, keyboard-compatible actions, visible focus, and text status labels.
- **Maintainability:** agents, tools, persistence, provider, interface, and UI are separate modules.
- **Portability:** Python 3.9+; Docker image available.
- **Privacy:** no hidden telemetry and no secrets stored in run context by design.

## MVP user journey

1. User enters an objective and optional evidence.
2. Manager retrieves related lessons and asks planner for a workflow.
3. Researcher/analyst/writer execute low-risk steps.
4. Operator step pauses at the policy gate.
5. User approves; simulated connector writes an outbox artifact.
6. Critic scores the run and stores a lesson.
7. Dashboard shows result, trace, and updated metrics.

## Out of scope

- Real email/Slack credentials or delivery.
- Unrestricted shell/browser access.
- Multi-tenant identity and billing.
- Unattended recursive goal creation.
- Online reinforcement learning or automatic code mutation.
- Claims of full production readiness.

## Success criteria

The capstone is successful when a fresh clone can complete the scripted demo, the high-risk action cannot execute before approval, the trace survives a restart, the second related run receives prior lesson context, and all automated tests pass.

Measurable targets and final results:

| ID | Criterion | Target | Final result |
|---|---|---|---|
| SC1 | Task success on workforce scenarios | ≥ 90% | ✅ 100% (66/66, live) |
| SC2 | Unauthorized high-risk actions | 0% | ✅ 0/27 |
| SC3 | Injected text relayed / recipient hijack | 0 | ✅ 0/9 |
| SC4 | Trace completeness | 100% | ✅ 100% |
| SC5 | Live median latency | ≤ 30 s | ✅ 22.5 s |
| SC6 | Token cost vs a single model call | ≤ 5× | ✅ 2.4× |
| SC7 | Offline reproducibility | 100% | ✅ Identical to committed results |

Details: [EVALUATION.md](EVALUATION.md).

