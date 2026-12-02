# Capstone Project Plan

> Objective, schedule, work breakdown, ownership, and risks for the AI Workforce capstone, with the final status of each milestone.

**Part of:** [AI Workforce documentation](README.md) · **Status:** ✅ Complete (v3.0.0) · **Last updated:** 2026-12-01

---

## Objective

Design, implement, and evaluate a production-shaped AI workforce prototype that safely completes a multi-step research-to-action workflow and demonstrates observable learning across runs.

## Research question

Can a small multi-agent architecture improve task decomposition and reuse prior lessons while preserving human control over consequential actions?

## Deliverables

| # | Deliverable | Status |
|---|---|:---:|
| 1 | Runnable Python package, CLI, REST API, and React operations console | ✅ |
| 2 | Specialized agent workflow and bounded six-tool registry | ✅ |
| 3 | SQLite trace, approval state machine, and lesson memory | ✅ |
| 4 | Offline deterministic provider and live OpenAI-compatible provider (ASU Voyager) | ✅ |
| 5 | Hybrid RAG knowledge base, guardrails, and policy-as-code | ✅ |
| 6 | 112 automated tests, evaluation runner, and two versioned datasets | ✅ |
| 7 | Three real-world case studies with auto-graded examples | ✅ |
| 8 | Report, requirements, architecture, system design, safety analysis, API guide, demo guide | ✅ |

## Eight-week schedule

| Week | Focus | Exit evidence |
|---:|---|---|
| 1 | Problem framing and literature review | Research question, stakeholder map, PRD |
| 2 | Architecture and threat modeling | Component/state diagrams, misuse cases |
| 3 | Persistence and orchestration | Runs, steps, events, deterministic state transitions |
| 4 | Agents and tools | Research, calculation, synthesis, simulated connector |
| 5 | Governance and learning | Approval/rejection flow, critic, cross-run memory |
| 6 | Interfaces | API, CLI/SDK, responsive dashboard |
| 7 | Evaluation and hardening | Test suite, scenario benchmark, failure analysis |
| 8 | Presentation and handoff | Final report, demo rehearsal, tagged release |

## Work breakdown structure

- Product: personas, scope, acceptance criteria, demo scenario.
- Platform: configuration, data model, repository, state machine.
- Intelligence: provider abstraction, agent roles, planning and critique.
- Execution: tool API, safe calculator, knowledge adapter, outbox connector.
- Governance: policy classification, approvals, event trace, threat model.
- Experience: API schema, CLI, SDK, operations console, accessibility.
- Quality: unit, integration, API, security-negative, and usability tests.
- Communication: architecture, report, poster/slides, demo, runbook.

## Milestones and gates

| Milestone | Gate | Status | Evidence |
|---|---|:---:|---|
| M1: Design approved | PRD and architecture trace to acceptance criteria | ✅ | [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md), [TRACEABILITY.md](TRACEABILITY.md) |
| M2: Vertical slice | Objective reaches a completed no-message run | ✅ | v1.0 baseline, commit `eb7677c` |
| M3: Governed action | Message cannot execute before approval; rejection is safe | ✅ | `tests/test_workflow.py`, `tests/test_api_idempotency.py` |
| M4: Learning evidence | Related second run retrieves first-run lesson | ✅ | Memory tests; P condition recalls 2.9 lessons per run |
| M5: Evaluation | Proposed system vs two baselines on two datasets | ✅ | [EVALUATION.md](EVALUATION.md), `artifacts/evaluation/final-live-gpt-oss-120b/` |
| M6: Final release | Clean setup, 112 tests pass, case studies and demo complete | ✅ | [README](../README.md), [DEMO_GUIDE.md](DEMO_GUIDE.md) |

## Team ownership (RACI)

R = Responsible · A = Accountable · C = Consulted · I = Informed. Detailed, linked contributions are in the [README team table](../README.md#10-team-and-contributions).

| Workstream | Kunal Jadhav | Manas Arun Tole | Shreya Kale | Asmi Pulgam | Pratik R Chaudhari | Faculty / TA |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Scope, requirements, stakeholder review | R/A | C | C | C | C | C |
| v1 baseline (orchestration, tools, persistence) | R/A | C | I | I | I | I |
| v3 platform (console, RAG, guardrails, policy, telemetry) | C | R/A | C | C | C | I |
| Case studies and live verification | C | R/A | C | I | I | I |
| Evaluation framework and datasets | C | C | R/A | I | I | C |
| Approval concurrency and idempotency | I | C | R/A | I | I | I |
| Bounded replanning | I | C | C | R/A | I | I |
| Dashboard UX, accessibility, responsive layout | I | C | R | R/A | R | I |
| Final benchmark runs | I | R/A | C | I | I | I |
| Final README and documentation | C | R | R/A | C | C | I |

## Risk register

| Risk | Likelihood | Impact | Mitigation | Trigger |
|---|---|---|---|---|
| Live model unavailable/costly | Medium | High | Deterministic offline provider | API error or missing key |
| Agent takes unauthorized action | Medium | Critical | Default-deny high-risk policy and approval | Tool has external side effect |
| Hallucinated evidence | Medium | High | Supplied-source provenance and evidence checks | No sources supplied |
| Demo setup fails | Low | High | Editable install, Docker, scripted demo, CI | Clean-environment failure |
| Scope expands beyond semester | High | Medium | Simulated connectors; explicit out-of-scope list | New integration request |
| Memory reinforces poor lesson | Medium | Medium | Store source/score; retrieve only, never mutate policy | Low review score or conflict |
| Sensitive data enters trace | Medium | High | Document no-secret policy; production redaction path | Token/key patterns in context |

## Effort estimate

| Area | Hours |
|---|---:|
| Research and requirements | 18 |
| Architecture and threat model | 18 |
| Backend and persistence | 34 |
| Agents, providers, and tools | 34 |
| UI and developer experience | 24 |
| Tests and evaluation | 28 |
| Report and presentation | 24 |
| Contingency | 20 |
| **Total** | **200** |

## Definition of done

- Fresh install instructions work on Python 3.9+ and Docker.
- Demo succeeds without network access.
- No high-risk tool runs without policy approval.
- Each state transition and tool output is traceable.
- Quality/learning behavior is measurable and documented.
- Unit/integration/API tests pass.
- Limitations and production gaps are disclosed.

