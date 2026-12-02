# AI Workforce Documentation

> Everything beyond the [main README](../README.md): design, evaluation, case studies, demo scripts, safety, and operations.

---

## Where to start

| If you want to… | Read |
|---|---|
| Understand the system in 10 minutes | [Architecture](ARCHITECTURE.md) |
| Understand it in depth | [System Design Guide](SYSTEM_DESIGN.md) |
| See the results and how they were measured | [Evaluation](EVALUATION.md) |
| Run or present the demo | [Case studies](CASE_STUDIES.md) → [Live demo guide](DEMO_GUIDE.md) → [Poster demo script](DEMO_SCRIPT.md) |
| Integrate over HTTP | [API guide](API.md) |
| Review safety and ethics | [Safety, ethics, and threat model](SAFETY_AND_ETHICS.md) |
| Operate a server | [Operations runbook](OPERATIONS.md) |

## All documents

### Product and planning

| Document | Contents |
|---|---|
| [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md) | Users, jobs to be done, functional and non-functional requirements, success criteria with final results |
| [PROJECT_PLAN.md](PROJECT_PLAN.md) | Objective, schedule, deliverables, milestones with status, team ownership (RACI), risks |
| [TRACEABILITY.md](TRACEABILITY.md) | Requirement → component → test → where to see it; safety-control traceability |
| [GITHUB_ISSUE_DRAFTS.md](GITHUB_ISSUE_DRAFTS.md) | Scoped work items, with status and resolving pull requests |

### Design

| Document | Contents |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components, state machine, tool contract, data model, self-improvement loop |
| [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md) | Full design: control loop, live run walkthrough, components, AI techniques, governance, streaming, frontend, observability, threat model, failure modes, ADRs |
| [API.md](API.md) | REST and SSE endpoints, approval flow, error model |
| [ACCESSIBILITY.md](ACCESSIBILITY.md) | Accessibility features, known gaps, verification steps |

### Evaluation and evidence

| Document | Contents |
|---|---|
| [EVALUATION.md](EVALUATION.md) | Conditions, datasets, metrics, commands, final results, analysis, threats to validity |
| [CASE_STUDIES.md](CASE_STUDIES.md) | Three real-world problems, knowledge bases, expected answers, verification record |
| [CAPSTONE_REPORT.md](CAPSTONE_REPORT.md) | Written report: background, design, implementation, results, failure analysis, references |
| [SUBMISSION_CHECKLIST.md](SUBMISSION_CHECKLIST.md) | Final rubric mapped to evidence in the repository |

### Demo and operations

| Document | Contents |
|---|---|
| [DEMO_GUIDE.md](DEMO_GUIDE.md) | Easy / Hard / Expert live demo, tab by tab, with screenshots |
| [DEMO_SCRIPT.md](DEMO_SCRIPT.md) | Five-minute poster-session walkthrough and likely questions |
| [OPERATIONS.md](OPERATIONS.md) | Start, monitor, back up, troubleshoot, and respond to incidents |
| [SAFETY_AND_ETHICS.md](SAFETY_AND_ETHICS.md) | Assets, threats, controls, red-team tests, ethics, deployment checklist |

## Images

| Folder | Contents |
|---|---|
| [`assets/screenshots/`](assets/screenshots/) | Current v3 console screenshots, captured in offline demo mode |
| [`demo/`](demo/) | Screenshots from live ASU Voyager runs (IR1, IR2, PR3), used in the demo guide |
