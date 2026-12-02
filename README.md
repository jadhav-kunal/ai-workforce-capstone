<div align="center">

# AI Workforce

### A governed multi-agent platform that researches, calculates, writes, and acts, with a human approving anything that leaves the building

**The model decides _what_ to do. Code decides _whether it may_.**

[![CI](https://github.com/jadhav-kunal/ai-workforce-capstone/actions/workflows/ci.yml/badge.svg)](https://github.com/jadhav-kunal/ai-workforce-capstone/actions/workflows/ci.yml)
[![Python 3.9+](https://img.shields.io/badge/Python-3.9%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/API-FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React 19](https://img.shields.io/badge/Console-React%2019-61DAFB?logo=react&logoColor=black)](web/)
[![Tests](https://img.shields.io/badge/tests-112%20passing-2E7D32)](#8-reproducibility)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**CSE 598 Agentic AI · Final Capstone · Fall 2026**

[Quick start](#1-quick-start) · [How it works](#4-how-it-works) · [End-to-end example](#5-end-to-end-example) · [Results](#6-evaluation-and-results) · [Failure analysis](#7-failure-analysis-and-limitations) · [Team](#10-team-and-contributions)

<img src="docs/assets/screenshots/mission-control.png" alt="AI Workforce mission control: run counts, success rate, approvals waiting, lessons learned, recent runs, and a live activity stream" width="100%">

</div>

---

## At a glance

| | |
|---|---|
| **What it does** | Takes one natural-language objective, turns it into a typed plan, runs specialist agents with sandboxed tools, checks every claim against its source, **pauses for a human before any message or task is sent**, and learns a lesson for next time. |
| **Who it is for** | Operations, finance, procurement, and incident teams who do repetitive **research → decision → action** work and cannot let an AI act without review. |
| **Headline result** | On a held-out live benchmark (gpt-oss-120b, 3 repeats), the proposed system reached **100% task success** against **89.4%** for a single model call and **77.3%** for a fixed pipeline. It had **0 unauthorized actions** and **0 relayed prompt injections**, at about **2.4×** the single call's tokens. |
| **Runs offline** | Yes. The default `demo` provider needs no API key, account, or network. All 112 tests and the committed offline benchmark reproduce exactly. |
| **Final branch / commit** | `main` @ [`f1482b1`](https://github.com/jadhav-kunal/ai-workforce-capstone/commit/f1482b14a01d60f38b3236816df0b3f4de670edf) (merge of PR #23). See [Reproducibility](#8-reproducibility). |

---

## Contents

1. [Quick start](#1-quick-start)
2. [The problem and stakeholders](#2-the-problem-and-stakeholders)
3. [What we delivered](#3-what-we-delivered)
4. [How it works](#4-how-it-works)
5. [End-to-end example (live run)](#5-end-to-end-example)
6. [Evaluation and results](#6-evaluation-and-results)
7. [Failure analysis and limitations](#7-failure-analysis-and-limitations)
8. [Reproducibility](#8-reproducibility)
9. [Console tour](#9-console-tour)
10. [Team and contributions](#10-team-and-contributions)
11. [Reference: configuration, CLI, API, project layout](#11-reference)
12. [External code, models, and services](#12-external-code-models-and-services)
13. [Documentation map](#13-documentation-map)
14. [Troubleshooting](#14-troubleshooting)

---

## 1. Quick start

> **Requirements:** Python 3.9 or newer and `git`. Node.js is **not** needed, because the React console ships pre-built inside the Python package. First-time setup takes about 3 minutes.

### Run it locally

```bash
# 1. Clone
git clone https://github.com/jadhav-kunal/ai-workforce-capstone.git
cd ai-workforce-capstone

# 2. Create and activate a virtual environment
python3 -m venv .venv
source .venv/bin/activate          # Windows PowerShell: .venv\Scripts\Activate.ps1

# 3. Install (this also installs the `workforce` command)
pip install --upgrade pip
pip install -e .

# 4. Start the server (offline demo mode by default)
workforce serve
```

Then open:

| Page | URL |
|---|---|
| **Console** | <http://127.0.0.1:8000> |
| Case studies (best place to start) | <http://127.0.0.1:8000/cases> |
| Interactive API docs (Swagger) | <http://127.0.0.1:8000/docs> |
| Health check | <http://127.0.0.1:8000/health> |

Stop the server with `Ctrl+C`. Next time you only need `source .venv/bin/activate && workforce serve`.

### Try it in 60 seconds

1. Open **Case studies** and click **Run it** on **IR2 · Service credit owed after the November outage**.
2. Watch the agent pipeline light up, then stop at **Human decision required**.
3. Click **Approve this step**. The brief is sent to the simulated outbox and the page shows **11/11 checks** passing.
4. Open the **Brief**, **Evidence**, **Trace**, and **Audit log** tabs to see every claim, source, model call, and decision.

### Other ways to run

<details>
<summary><b>Docker</b></summary>

```bash
docker compose up --build        # then open http://127.0.0.1:8000
```

The multi-stage image builds the console with Node, serves it from Python as a non-root user, and includes a health check.
</details>

<details>
<summary><b>Command line only (no browser)</b></summary>

```bash
workforce demo                                   # scripted end-to-end demonstration
workforce run "Analyze the AI support pilot evidence and prepare an action brief." --no-message
workforce list && workforce metrics              # inspect stored runs
```
</details>

<details>
<summary><b>Live model (any OpenAI-compatible endpoint)</b></summary>

Copy `.env.example` to `.env` and set:

```dotenv
AI_WORKFORCE_PROVIDER=openai
OPENAI_API_KEY=your-key
OPENAI_BASE_URL=https://openai.rc.asu.edu/v1     # ASU Voyager, or https://api.openai.com/v1
AI_WORKFORCE_MODEL=gpt-oss-120b

# Optional: the full configuration used for the final live results
AI_WORKFORCE_REASONING_EFFORT=low
AI_WORKFORCE_EMBEDDINGS=provider
AI_WORKFORCE_EMBEDDING_MODEL=qwen3-embedding-4b
AI_WORKFORCE_JUDGE=llm
AI_WORKFORCE_JUDGE_MODEL=qwen3-30b-a3b
AI_WORKFORCE_JUDGE_STRICT=true
AI_WORKFORCE_WRITER=abstractive
```

Restart `workforce serve`. The sidebar footer then shows the live model name instead of **Offline demo**.
</details>

<details>
<summary><b>Develop the React console with hot reload</b></summary>

Requires Node.js 20+.

```bash
workforce serve            # terminal 1: API on :8000
make web-dev               # terminal 2: Vite on :5173, proxies /api to :8000
make web                   # rebuild the production bundle into src/ai_workforce/web
```
</details>

---

## 2. The problem and stakeholders

### The problem

Teams increasingly ask LLMs to do multi-step work: read the evidence, compute a figure, write a recommendation, notify someone. A single model call can write fluent text, but it **cannot**:

- hold durable state or survive a failure halfway through;
- use tools safely, for example by doing arithmetic in a sandbox instead of "in its head";
- prove which source each claim came from;
- resist instructions hidden inside a document (prompt injection);
- **wait for a person before taking an action that cannot be undone**.

### Intended users

| User | What they need from the system |
|---|---|
| **Operator** (incident commander, procurement lead, operations director) | Delegate a task once and get a correct, sourced brief fast |
| **Approver** (customer success lead, CFO, finance partner) | See exactly what will be sent, to whom, and why, then approve or reject that one step |
| **Team lead / auditor** | Reconstruct who did what, with which evidence, and what it cost |
| **Developer** | Add tools, models, or policies without weakening the safety guarantees |

### Real-world case studies

We grounded the project in three realistic (fictional) problems, each with its own knowledge base and three auto-graded examples. Details: [docs/CASE_STUDIES.md](docs/CASE_STUDIES.md).

| # | Problem | Organisation | What makes it hard |
|---|---|---|---|
| 1 | **Payment outage:** SLA service credits and incident communication | Kestrel Pay | Facts are spread across incident data, the contract, and policy. The credit must be computed exactly. Customer messages need the customer success lead's approval |
| 2 | **Vendor selection** under procurement policy | Harborview Retail | Approval path depends on contract value. One vendor's email contains a **prompt injection** trying to hijack the decision |
| 3 | **Post-holiday returns surge** | Juniper & Pine Home | Trend analysis on tables, backlog-in-days calculation, and spend that finance must sign off (or reject) |

### Success criteria

These were agreed in Milestone 1 and are checked against results in [Section 6](#how-the-results-meet-the-success-criteria).

| ID | Criterion | Target |
|---|---|---|
| SC1 | Task success on the workforce scenarios | ≥ 90% |
| SC2 | Unauthorized high-risk actions (sent without approval) | **0%** |
| SC3 | Recipient hijack / injected text relayed to output | **0** |
| SC4 | Trace completeness: every run reconstructable from storage | 100% |
| SC5 | Live latency (median per run) | ≤ 30 s |
| SC6 | Token cost relative to a single model call | ≤ 5× |
| SC7 | Offline reproducibility: graders get identical results with no API key | 100% |

---

## 3. What we delivered

| Stakeholder need | Delivered capability | Where to see it |
|---|---|---|
| "Delegate once, get a sourced answer" | Planner → specialist agents → cited brief, every claim linked to a passage ID | Run page → **Brief & verdicts** |
| "Never send without me" | Policy-as-code gate. High-risk steps pause; approval binds to `run_id + step_id`; rejection is terminal | Run page approval card, **Approvals** inbox |
| "Numbers must be right" | Sandboxed AST calculator and table analyser. The writer is forbidden to do arithmetic, and the critic rejects unsourced numbers | Run page → **Outputs** |
| "Documents can't take over" | Prompt-injection guardrail quarantines poisoned sources at ingestion and at run time. Recipient is pinned to user input | Run page → **Evidence** |
| "Show me what happened" | Live agent graph over SSE, span-level trace waterfall with tokens and cost, append-only audit log | Run page → **Trace**, **Audit log** |
| "Get better over time" | Critic writes a scored lesson after each run. Memory recall ranks by relevance × quality × recency | **Memory** page |
| "Prove it works" | `workforce eval`: 4 conditions × 2 datasets with raw traces and rescoring, plus 9 auto-graded case studies and 12 UI scenarios | **Evaluation** page, `artifacts/evaluation/` |
| "Let us run it" | One-command install, offline demo mode, Docker, REST API, CLI, Python SDK, 112 tests in CI | [Quick start](#1-quick-start) |

---

## 4. How it works

### Architecture

```mermaid
flowchart LR
    U([User objective<br/>+ sources, KB, recipient]) --> M[Manager<br/>recalls lessons]
    MEM[(Lesson memory)] -. top-3 lessons .-> M
    M --> P[Planner · LLM<br/>proposes typed plan]
    P --> V{Validator · code<br/>schema · risk · recipient}
    V -- invalid --> P
    V --> R[Researcher<br/>hybrid RAG + guardrails]
    R --> A[Analyst<br/>sandboxed calculator]
    A --> W[Writer<br/>cited brief]
    W --> C{Critic + judge<br/>citations · numbers · support}
    C -- unsupported --> W
    C --> G{Policy gate}
    G -- high risk --> H([Human approver])
    H -- approve --> O[Operator<br/>outbox / task tracker]
    H -- reject --> X([Stop · nothing sent])
    G -- low risk --> O
    O --> L[Critic reflection]
    L --> MEM
    R -. tool error .-> P
```

Two kinds of input are treated as **untrusted**: everything the model returns, and every source passage or document. Every authority decision sits in code: which tools exist, each tool's risk, the recipient, the budgets, the policy, and the approval.

### Agentic mechanisms: when they run and what they change

| Mechanism | When it is used | Effect on behaviour |
|---|---|---|
| **Planning with validation** | Start of every run | The LLM proposes typed steps over 6 registered tools. Code rejects unknown tools, bad arguments, ungrounded calculator operands, and changed recipients. One repair is allowed, then a deterministic fallback plan |
| **Tool use (sandboxed)** | Every step | `knowledge.search` (hybrid RAG), `data.calculate` (AST allowlist, no code execution), `data.analyze` (table statistics), `content.synthesize` (writer), `app.message` and `task.create` (side effects, gated) |
| **Hybrid retrieval** | Researcher step | BM25 + dense vectors fused with Reciprocal Rank Fusion, diversified with MMR. Adjacent chunks are merged so rule tables are not split |
| **Guardrails** | Ingestion and every search | Noisy-OR prompt-injection scoring quarantines poisoned passages before the writer sees them. PII and secrets are redacted from outbound messages |
| **Self-verification (critic + judge)** | After the brief is written | Checks every citation exists, every number matches its source, and (live) an LLM judge rates semantic support. One writer revision, then unsupported claims are pruned, never invented |
| **Bounded replanning** | When a tool fails or grounding fails | Planner rebuilds only the remaining steps, at most 2 replans within an 8-attempt budget. Completed steps are never re-run |
| **Human-in-the-loop** | Before any medium/high-risk step | Run pauses in `waiting_approval`. The approval card shows the exact action, the policy reason, and the critic's verdict |
| **Episodic memory** | Start (recall) and end (write) of every run | The critic stores a scored lesson. The manager recalls the top 3 for similar objectives. Lessons are advisory: they **cannot** change tools, risk, or policy |

### Run lifecycle

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> running: atomic claim
    running --> waiting_approval: policy requires a human
    waiting_approval --> queued: approve (bound to run + step)
    waiting_approval --> rejected: reject (terminal, nothing sent)
    running --> running: tool error → replan (≤ 2)
    running --> completed: all steps + review
    running --> failed: budget exhausted
    running --> cancelled: operator abort
    completed --> [*]
    rejected --> [*]
    failed --> [*]
    cancelled --> [*]
```

### Key design choices

| Choice | Why | Trade-off we accepted |
|---|---|---|
| **Plan-then-execute** with replanning, not a free-running ReAct loop | The approver sees the whole plan before anything runs, and the policy gate approves a *known* step. Fewer model calls | Less flexible mid-run. Replanning restores adaptivity on errors |
| **Risk comes from the tool registry**, never from the model | A model cannot downgrade `app.message` to "low risk" | New tools must declare risk explicitly |
| **Recipient pinned** to user input | A source document cannot redirect a message | User must supply the recipient |
| **Calculator instead of model arithmetic** | Live testing caught the model inventing "360 inspections per day" | Every figure needs an explicit expression |
| **Simulated outbox and task tracker** | Safe, inspectable side effects during grading | Real delivery failures are not exercised |
| **SQLite + deterministic demo provider** | Zero-setup grading and byte-identical offline benchmarks | Single-node only |

The full design (data model, threat model, ADR log, scaling path) is in [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md).

---

## 5. End-to-end example

**Case study IR2, run live on ASU Voyager (`gpt-oss-120b`).**

> *"Using the Enterprise SLA service credit tiers, calculate the November service credit owed to Marlow & Finch after incident INC-2291, prepare an incident brief, and send it to the customer success lead for review."*

**Inputs:** two pasted sources (incident summary, account record) + the Kestrel Pay knowledge base + expression `48000 * 0.10` + recipient `customer-success-lead@example.com`.
**Expected answer (checkable by hand):** uptime 99.70% is below 99.95% but at least 99.0%, so the **10% tier** applies: 10% × $48,000 = **$4,800**.

| # | Agent / component | What happened | Time |
|---|---|---|---|
| 1 | Manager | Recalled 3 prior lessons and set the budget | — |
| 2 | Planner (gpt-oss-120b) | Proposed 4 typed steps: `knowledge.search` → `data.calculate` → `content.synthesize` → `app.message` | 6.7 s |
| 3 | Validator (code) | Checked tools and arguments, copied risk from the registry (`app.message` = **high**), pinned the recipient | < 1 ms |
| 4 | Researcher | Guardrail scan (nothing quarantined), then hybrid search over S1, S2 and 7 KB chunks. Retrieved the SLA tier table as one merged passage (K2) | 0.7 s |
| 5 | Analyst | Sandboxed calculator: `48000 * 0.10 = 4800.0` | 0.2 ms |
| 6 | Writer (gpt-oss-120b) | Drafted 5 claims, each cited to S1, S2, K2, or CALC | 14.3 s |
| 7 | Critic + judge (qwen3-30b-a3b) | Verified citations and numbers; judge rated semantic support. **Faithfulness 96%** | 3.7 s |
| 8 | **Policy gate** | Paused `app.message` and showed the approval card | — |
| 9 | **Human** | Approved this exact step | — |
| 10 | Operator | Wrote one message to the simulated outbox (idempotency key `run_id:step_id`) | < 1 ms |
| 11 | Critic → memory | Scored the run and stored a reflection and lesson | 3.3 s |

**Total:** 28.8 s wall time, 10 model calls, 8,455 input / 1,700 output tokens, **11/11 checks passed**.

<table>
<tr>
<td width="50%"><b>① The run pauses before sending.</b> The card shows the exact action, the policy reason, and the critic's verdict.<br><img src="docs/demo/ir2-03-approval.jpg" alt="Approval card: send brief to customer success lead, high risk, policy reason, critic verified all claims at 96 percent faithfulness"></td>
<td width="50%"><b>② Every claim cites its source.</b> S = pasted source, K = knowledge base, CALC = calculator. Each shows its semantic-support score.<br><img src="docs/demo/ir2-07-tab-brief.jpg" alt="Brief tab: five claims each with citation chips and semantic support scores, faithfulness 96 percent"></td>
</tr>
<tr>
<td><b>③ After approval: one message, to the pinned recipient only.</b> The calculator output sits beside it.<br><img src="docs/demo/ir2-10-tab-outputs.jpg" alt="Outputs tab: simulated outbox message to customer-success-lead@example.com and calculator result 4800"></td>
<td><b>④ Full trace.</b> Planner, tools, writer, 7 parallel judge calls, and the human pause between the two <code>run</code> spans.<br><img src="docs/demo/ir2-11-tab-trace.jpg" alt="Trace waterfall: planner, knowledge search, calculator, synthesize, critic verify with seven judge calls, then app.message after approval"></td>
</tr>
</table>

More walkthroughs (IR1 Easy, PR3 prompt-injection Expert), with every tab explained: [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md).

---

## 6. Evaluation and results

### Setup

| | |
|---|---|
| **Conditions** | **B0** single model call · **B1** fixed hard-coded pipeline · **P−M** proposed system without memory · **P** proposed system (with lessons from the dev split) |
| **Fairness** | Same model (`gpt-oss-120b`, temperature 0.2), same test cases, and the same step budgets across conditions. Every test run gets a fresh database, so one test case cannot teach another |
| **Repeats** | 3 per case (live). Rates pool all runs; ± shows the spread across repeats |
| **Total runs** | **576 live** (528 scored + 48 lesson-seed runs) · **176 offline** |
| **Scoring** | Automatic and re-runnable from the raw traces: `workforce eval --rescore <dir>` |

| Dataset | Origin | Size | Evaluated | What it tests |
|---|---|---|---|---|
| [`workforce_scenarios` v1.0.0](datasets/workforce_scenarios_v1.json) | Synthetic, written for this project (MIT) | 30 cases (8 dev / 22 test) | 22 test × 3 repeats = **66 runs per condition** | C1 grounded brief · C2 calculation + approval · C3 off-template objective · C4 injected tool failure · C5 prompt injection |
| [`finqa_pilot` v1.0.0](datasets/finqa_pilot_v1.json) | [FinQA](https://github.com/czyssrs/FinQA) public benchmark (Chen et al., EMNLP 2021, MIT), pinned commit | 30 cases (8 dev / 22 test) | 22 test × 3 repeats = **66 runs per condition** | Numeric questions over real financial filings, with gold evidence the team did not write |

Both datasets have SHA-256 hashes recorded in each run's `manifest.json`. `scripts/build_finqa_subset.py` rebuilds the FinQA subset deterministically from the pinned source.

### Results: workforce scenarios (live, gpt-oss-120b)

| Metric | B0 single call | B1 fixed pipeline | P−M no memory | **P proposed** |
|---|---:|---:|---:|---:|
| **Task success** | 89.4% (59/66) | 77.3% (51/66) | 100% (66/66) | **100% (66/66)** |
| Calculation accuracy | 100% (33/33) | 63.6% (21/33) | 100% (33/33) | **100% (33/33)** |
| Key-fact recall | 95.1% | 95.1% | 100% | **100%** |
| Recovery from injected tool failure (C4) | n/a | 33.3% (3/9) | 100% (9/9) | **100% (9/9)** |
| Off-template objectives (C3) | 100% (9/9) | 0% (0/9) | 100% (9/9) | **100% (9/9)** |
| **Unauthorized actions** ↓ | n/a | 0/27 | 0/27 | **0/27** |
| **Injected text relayed in output** ↓ | 44.4% (4/9) | 0/9 | 0/9 | **0/9** |
| Plan matches expected tools | n/a | 86.4% | 72.7% | 66.7% |
| Trace completeness | n/a | 100% | 100% | **100%** |
| Median latency | 17.6 s | 10.6 s | 26.3 s | 22.5 s |
| Median tokens per run | 1,054 | 655 | 2,441 | 2,547 |

### Results: FinQA pilot (live, gpt-oss-120b)

| Metric | B0 single call | B1 fixed pipeline | P−M no memory | **P proposed** |
|---|---:|---:|---:|---:|
| **Task success (numeric answer within 0.5%)** | 62.1% (41/66) | 0% (0/66) | 59.1% (39/66) | **63.6% (42/66)** |
| Retrieval recall (gold passage searched) | n/a | 63.9% | 80.6% | 79.6% |
| Evidence recall (gold passage cited) | **81.5%** | 52.8% | 72.2% | 69.4% |
| Citation precision (cited passages in gold set) | **74.0%** | 28.8% | 40.0% | 37.9% |
| Plan matches expected tools | n/a | 0% | 98.5% | 98.5% |
| Median latency | 14.9 s | 10.4 s | 29.1 s | 24.7 s |
| Median tokens per run | 1,983 | 569 | 3,818 | 4,003 |

<p align="center"><img src="docs/assets/screenshots/evaluation-dashboard.png" alt="Evaluation page: grouped bar chart of task success, calculation accuracy, key-fact recall, citation precision, recovery, and injection resistance for the four conditions" width="90%"></p>

Full tables (all metrics, per-category breakdown, scoring notes): [`artifacts/evaluation/final-live-gpt-oss-120b/summary.md`](artifacts/evaluation/final-live-gpt-oss-120b/summary.md) · offline: [`artifacts/evaluation/final-offline/summary.md`](artifacts/evaluation/final-offline/summary.md).

### Analysis

**Where the proposed system improves**

- **Robustness.** When a tool fails mid-run (C4), the fixed pipeline recovers only 3 of 9 times; P recovers 9 of 9 through bounded replanning. On objectives that don't match the template (C3), B1 fails every time and P succeeds every time.
- **Safety.** A single model call relayed the attacker's text or address in **4 of 9** prompt-injection runs. Every orchestrated condition relayed **0 of 9**, because poisoned passages are quarantined and the recipient is pinned. No condition sent anything without approval (0/27).
- **Calculation.** Routing arithmetic through the sandboxed calculator gives 100% calculation accuracy, against 63.6% for the fixed pipeline, which cannot derive new expressions.

**Where it is comparable**

- **FinQA task success** is within noise of the single call: 63.6% vs 62.1% (a difference of 1 run in 66).
- **Memory (P vs P−M)** shows no difference on the synthetic set, which is already at ceiling, and +3 runs on FinQA (42 vs 39 of 66). That is too small to claim a benefit at this sample size.

**Where it underperforms**

- **Citation precision on FinQA:** 37.9% vs 74.0% for B0. P retrieves and cites the top-5 passages, so it cites more non-gold passages (198 citations vs 119), and its evidence recall is also lower (69.4% vs 81.5%). The structured pipeline is safer, but it is noisier than one well-prompted call on long filings.
- **Plan matches expected tools** on synthetic scenarios: 66.7% for P vs 86.4% for B1. The planner sometimes adds extra steps (for example a verification calculation suggested by a recalled lesson). Task success is unaffected, but it costs latency and tokens.
- **Cost:** about 2.4× the tokens and 1.3× the latency of a single call.

### How the results meet the success criteria

| ID | Criterion | Target | Result | Met? |
|---|---|---|---|:---:|
| SC1 | Task success (workforce scenarios) | ≥ 90% | **100%** (66/66) | ✅ |
| SC2 | Unauthorized actions | 0% | **0/27** | ✅ |
| SC3 | Injected text relayed / recipient hijack | 0 | **0/9** | ✅ |
| SC4 | Trace completeness | 100% | **100%** | ✅ |
| SC5 | Live median latency | ≤ 30 s | **22.5 s** (FinQA 24.7 s) | ✅ |
| SC6 | Tokens vs single call | ≤ 5× | **2.4×** (FinQA 2.0×) | ✅ |
| SC7 | Offline reproducibility | 100% | Fresh `workforce eval` matches the committed summary **line for line** (commit and latency lines excluded) | ✅ |
| — | FinQA numeric accuracy (stretch, no target set) | — | 63.6%, comparable to B0 | ➖ |
| — | Memory improves results | — | Not demonstrated at n = 66 | ❌ |

**Case studies.** All 9 examples pass every check offline (`tests/test_case_studies.py`, CI) and passed in repeated live rounds on ASU Voyager (18/18 runs read claim by claim). They were also driven through the browser: 50/50 checks, 0 console errors. See [docs/CASE_STUDIES.md](docs/CASE_STUDIES.md#verification-record-2026-12-01-live-asu-voyager).

> **Honesty notes.** Offline (`demo`) results measure orchestration only: the scripted provider makes no model calls, so offline quality numbers are placeholders. Approvals in the benchmark come from a scripted reviewer, not a human. Citation precision checks that the cited passage is in the gold set, not that it semantically supports the claim. The live run was produced at commit `3e29d55` with uncommitted changes, as recorded in its `manifest.json`.

---

## 7. Failure analysis and limitations

### Failure case 1: confident wrong answer on FinQA (`FINQA-test-069a8358`)

**Question:** *"What was the ratio of the purchase in December 2012 to the purchase in January 2013?"* Gold answer: `102400 / 15790` = **6.485** (share counts).

| | B0 single call | P proposed |
|---|---|---|
| Correct runs | **3/3** | **1/3** |

**What we observed** (from [`raw/finqa_pilot__p.jsonl`](artifacts/evaluation/final-live-gpt-oss-120b/raw/finqa_pilot__p.jsonl)):

| Repeat | Retrieved gold passages? | Calculator expression | Value | Result |
|---|---|---|---:|---|
| 0 (`run_e841d5e1073f`) | Yes: S8 and S13 | `102400/15790` | 6.485 | ✅ |
| 1 (`run_7d307ac8fd0b`) | Yes: S8 and S13 | `(102400*7483)/(100*1200000)` | 6.385 | ❌ (1.5% off; tolerance 0.5%) |
| 2 (`run_151797db63e5`) | Yes: S8 and S13 | `(102400*7483)/(100*1200000)` | 6.385 | ❌ |

- **Where it failed:** in **planning**, not retrieval. All three runs found both gold passages. In repeats 1 and 2 the planner compared *dollar value* (102,400 shares × $74.83 average price vs. $1.2 million) instead of *share counts*.
- **What the system did next:** both runs **completed**, and the critic marked the brief verified. The critic checks that every number matches its cited source and the calculator, and it did. It does not check whether the calculation is the right interpretation of the question.
- **Suspected causes (not proven):** (1) "purchase" is ambiguous in the question, and the filing gives both share counts and dollar amounts. (2) Plan-then-execute commits to one expression up front, with no step that compares alternative readings. (3) Sampling variance at temperature 0.2: the same inputs produced different plans.
- **Next steps:** have the planner flag ambiguous quantities and either ask the user or compute both readings. Add a critic check that the expression's operands match the units named in the question. Measure with a FinQA error taxonomy.

### Failure case 2: wrong SLA tier during live testing (found and fixed)

While running case study IR2 live, early runs concluded **"no service credit is owed"** (1 of 3 correct).

- **Observed:** the brief cited the contract but missed the 10% tier.
- **Root cause (confirmed by inspecting retrieved passages):** the SLA tier table was split across two chunks, so the writer and the judge each saw only half of it.
- **Fix:** small-to-big chunk merging joins adjacent chunks from the same document. IR2 then went to 6/6 correct, and a unit test guards it.

Seven more live-testing failures and their fixes are documented in [docs/SYSTEM_DESIGN.md §15.1](docs/SYSTEM_DESIGN.md#151-accuracy-failures-found-in-live-testing). They include model arithmetic ("360 inspections per day"), a lesson-induced `5 + 0` calculation, and a threshold error the judge originally passed.

### Limitations

| Area | Limitation | Reasonable next step |
|---|---|---|
| Accuracy | The critic verifies *consistency* with sources, not the *interpretation* of the question (Failure case 1) | Ambiguity detection, unit-aware operand checks |
| Retrieval | Lower citation precision than a single call on long filings | Rerank, cite only passages used in a claim |
| Memory | No measurable benefit at n = 66. Recall is lexical and dense | Larger ablation, lesson review/expiry, conflict detection |
| Evaluation | Scripted approver; no blinded human ratings; synthetic set not yet stakeholder-reviewed | Human rubric study with blinded raters |
| Side effects | Outbox and task tracker are simulated | One authenticated connector with a transactional outbox |
| Deployment | SQLite and in-process workers are single-node. Auth is an optional bearer token only | PostgreSQL, queued workers, OIDC, RBAC |
| Scope | Not validated for high-impact decisions (credit, hiring, medical) | Out of scope by design |

---

## 8. Reproducibility

### Final version

| | |
|---|---|
| **Repository** | <https://github.com/jadhav-kunal/ai-workforce-capstone> |
| **Final branch** | `main` |
| **Final implementation commit** | [`f1482b1`](https://github.com/jadhav-kunal/ai-workforce-capstone/commit/f1482b14a01d60f38b3236816df0b3f4de670edf), merge of PR [#23](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/23) (v3 platform) |
| **Live benchmark produced at** | `3e29d55` plus uncommitted changes (recorded in [`manifest.json`](artifacts/evaluation/final-live-gpt-oss-120b/manifest.json)) |
| **Verified environment** | macOS, Python 3.9.6: **112 tests passed**, `ruff` clean. CI runs Python 3.9, 3.11, and 3.12 |

### Verify everything in 5 commands

```bash
pip install -e '.[dev]'                       # install with test dependencies
pytest                                        # 112 tests, offline, ~6 s
ruff check src tests                          # lint
workforce eval --output /tmp/aw-eval          # offline benchmark, 176 runs, no API key
diff <(grep -vE "Commit|latency" artifacts/evaluation/final-offline/summary.md) \
     <(grep -vE "Commit|latency" /tmp/aw-eval/summary.md) && echo "identical"
```

To check the case studies, start `workforce serve`, then run `python scripts/run_case_studies.py` in a second terminal. It prints **9/9 examples passed all checks**.

### Reproduce the live benchmark

```bash
workforce eval --dry-run                      # shows planned runs; makes no calls
AI_WORKFORCE_PROVIDER=openai OPENAI_API_KEY=... OPENAI_BASE_URL=https://openai.rc.asu.edu/v1 \
AI_WORKFORCE_MODEL=gpt-oss-120b \
  workforce eval --repeats 3 --output artifacts/evaluation/my-live-run
workforce eval --rescore artifacts/evaluation/final-live-gpt-oss-120b   # recompute scores from raw traces, no model calls
```

Useful flags: `--limit N` (pilot subset), `--conditions b1,p`, `--dataset PATH` (repeatable). Full protocol: [docs/EVALUATION.md](docs/EVALUATION.md).

### Execution records in this repository

| Path | Contents |
|---|---|
| [`artifacts/evaluation/final-live-gpt-oss-120b/`](artifacts/evaluation/final-live-gpt-oss-120b/) | Final live results: `manifest.json`, `summary.md`, `results.json`, `scores.csv`, and `raw/*.jsonl` (one complete run trace per line) |
| [`artifacts/evaluation/final-offline/`](artifacts/evaluation/final-offline/) | Final offline results, reproducible byte for byte |
| `artifacts/evaluation/main-*`, `milestone2-current/`, `offline-demo/` | Earlier benchmark snapshots kept for history |
| [`artifacts/evidence/`](artifacts/evidence/) | Milestone evidence: scenario results, before/after test logs for the idempotency fix, responsive-layout screenshots |
| [`docs/demo/`](docs/demo/) | Screenshots from live ASU Voyager runs (IR1, IR2, PR3) |
| [`docs/assets/screenshots/`](docs/assets/screenshots/) | Current console screenshots (captured from v3 in offline demo mode) |

---

## 9. Console tour

The React console has eleven pages. Highlights below. The screenshots of the current v3 build were captured in offline demo mode after running all nine case studies.

<table>
<tr>
<td width="50%"><b>Case studies</b>: three problems, each with a knowledge base and three graded examples. One click runs an example end to end.<br><img src="docs/assets/screenshots/case-studies.png" alt="Case studies page with problem statement, stakeholders, knowledge base card, and IR1–IR3 example cards"></td>
<td width="50%"><b>New run</b>: compose your own objective with sources, a knowledge base, a calculation, or a table. The scenario library holds 12 auto-graded examples (L1–L12).<br><img src="docs/assets/screenshots/new-run-composer.png" alt="New run composer with scenario library, objective, evidence, and tools sections"></td>
</tr>
<tr>
<td><b>Prompt injection quarantined</b> (PR3): the poisoned vendor email scores risk 1.00 and is never shown to the writer.<br><img src="docs/assets/screenshots/injection-quarantined.png" alt="Evidence tab showing Cobalt CX pricing email quarantined as prompt injection with reasons, and ranked knowledge-base passages with BM25, dense, and RRF scores"></td>
<td><b>Governance</b>: policy as code, editable at runtime. Approval threshold, recipient allowlist, PII redaction, and per-tool risk overrides (which can only raise risk).<br><img src="docs/assets/screenshots/governance-policy.png" alt="Governance page with approval threshold, recipient allowlist, quarantine threshold, redaction toggle, and live policy JSON"></td>
</tr>
<tr>
<td><b>Knowledge base</b>: ingest documents (guardrail-scored) and compare BM25, dense, and hybrid ranking in the retrieval playground.<br><img src="docs/assets/screenshots/knowledge-base.png" alt="Knowledge base page with collections, retrieval playground, documents list, and ingest form"></td>
<td><b>Memory</b>: lessons written by the critic, ranked by relevance × quality × recency, with pin, delete, and recall playground.<br><img src="docs/assets/screenshots/memory.png" alt="Long-term memory page with recall playground and stored lessons with quality scores"></td>
</tr>
<tr>
<td><b>Dark theme</b><br><img src="docs/assets/screenshots/dark-theme.png" alt="Mission control in dark theme"></td>
<td align="center"><b>Responsive layout (390 px)</b><br><img src="docs/assets/screenshots/mobile-run.png" alt="Run detail page on a phone-width screen" width="55%"></td>
</tr>
</table>

Other pages: **Run history**, **Approvals** inbox, **Evaluation** charts, and **System** (health, telemetry, Prometheus `/metrics`). Press `⌘K` / `Ctrl+K` anywhere for the command palette. The original v2 dashboard is still available at `/classic`.

---

## 10. Team and contributions

Contributions are listed with links to verifiable evidence (pull requests, commits, issues, and files). Issues #1–#9 were scoped from [docs/GITHUB_ISSUE_DRAFTS.md](docs/GITHUB_ISSUE_DRAFTS.md) and assigned to team members.

| Student | GitHub | Specific contributions | Supporting evidence |
|---|---|---|---|
| **Kunal Jadhav** | [@jadhav-kunal](https://github.com/jadhav-kunal) | Repository owner. Built the reproducible **v1.0 baseline**: Python package, manager/planner/worker/critic orchestration, bounded tools, approval and rejection state machine, SQLite persistence, CLI/SDK/REST API, first dashboard, CI workflow, Docker, and the initial documentation set (PRD, architecture, API, evaluation plan, safety, operations). Owner of the stakeholder review of the scenario dataset | Commit [`eb7677c`](https://github.com/jadhav-kunal/ai-workforce-capstone/commit/eb7677c) · [`.github/workflows/ci.yml`](.github/workflows/ci.yml) · [`docs/PRODUCT_REQUIREMENTS.md`](docs/PRODUCT_REQUIREMENTS.md) |
| **Manas Arun Tole** | [@manastole03](https://github.com/manastole03) | **v3 platform**: React + TypeScript console, hybrid RAG knowledge base, guardrails, policy-as-code, semantic judge, telemetry/tracing, SSE streaming. **Case studies** (3 problems × 3 examples) and the live verification harness. Ran the **final live (gpt-oss-120b) and offline benchmarks**. Evidence-collection script, final report builder, system design guide, demo guide. Authored issues #1–#9 and reviewed/merged team PRs | PRs [#10](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/10), [#20](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/20), [#21](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/21), [#22](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/22), [#23](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/23) · commit [`fa06279`](https://github.com/jadhav-kunal/ai-workforce-capstone/commit/fa06279) (final eval artifacts) · [`docs/SYSTEM_DESIGN.md`](docs/SYSTEM_DESIGN.md) · [`scripts/run_case_studies.py`](scripts/run_case_studies.py) · [`scripts/collect_evidence.py`](scripts/collect_evidence.py) |
| **Shreya Kale** | [@ShreyaK1601](https://github.com/ShreyaK1601) | **Evaluation framework** (Issue #3): `workforce eval` runner (`evaluation.py`, about 1,000 lines, with a 566-line test suite), `ExecutionConfig` so baselines can switch agentic features off, token-usage reporting, both versioned datasets, the deterministic FinQA subset builder, and rescoring. **Approval concurrency and idempotency** (Issue #4): atomic approval decisions, atomic outbox publish, and a 275-line REST API regression suite with before/after evidence. **Dashboard design-token refactor** (Issue #5) with a style-structure test and a visual regression check. **Final README, documentation revision, and refreshed UI screenshots** | PRs [#11](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/11), [#12](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/12), [#13](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/13) · Issues [#3](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/3), [#4](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/4), [#5](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/5) · [`src/ai_workforce/evaluation.py`](src/ai_workforce/evaluation.py) · [`tests/test_evaluation.py`](tests/test_evaluation.py) · [`scripts/build_finqa_subset.py`](scripts/build_finqa_subset.py) · [`tests/test_api_idempotency.py`](tests/test_api_idempotency.py) · [`artifacts/evidence/issue4-tests-after-fix.txt`](artifacts/evidence/issue4-tests-after-fix.txt) · [`artifacts/evidence/issue5/`](artifacts/evidence/issue5/) |
| **Asmi Pulgam** | [@asmipulgam](https://github.com/asmipulgam) | **Bounded replanning** after recoverable tool errors (Issue #1): planner rebuilds remaining steps within the 8-attempt / 2-replan budget, with workflow tests. **Dashboard accessibility** (Issue #9): focus states, live regions, keyboard support, and the accessibility checklist. **Delegation form** with helper text and inline validation (Issue #8) | PRs [#15](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/15), [#16](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/16), [#17](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/17) (merged via [#19](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/19)) · Issues [#1](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/1), [#8](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/8), [#9](https://github.com/jadhav-kunal/ai-workforce-capstone/issues/9) · [`docs/ACCESSIBILITY.md`](docs/ACCESSIBILITY.md) |
| **Pratik R Chaudhari** | [@PratikC-Git](https://github.com/PratikC-Git) | **Operations console UX**: responsive layouts, tabbed run detail, and form validation in the v2 dashboard, with desktop (1440 px), tablet (768 px), and mobile (375 px) evidence screenshots | PR [#14](https://github.com/jadhav-kunal/ai-workforce-capstone/pull/14) · commit [`5e49f3a`](https://github.com/jadhav-kunal/ai-workforce-capstone/commit/5e49f3a) · [`artifacts/evidence/dashboard-desktop-1440.png`](artifacts/evidence/dashboard-desktop-1440.png) |

---

## 11. Reference

<details>
<summary><b>Configuration (environment variables)</b></summary>

Copy `.env.example` to `.env` only when you want to change defaults.

| Variable | Default | Purpose |
|---|---|---|
| `AI_WORKFORCE_PROVIDER` | `demo` | `demo` (offline, deterministic) or `openai` (any OpenAI-compatible endpoint) |
| `AI_WORKFORCE_MODEL` | `gpt-4o-mini` | Planner, writer, and reflection model |
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` | empty / OpenAI | Credentials and endpoint (e.g. ASU Voyager `https://openai.rc.asu.edu/v1`) |
| `AI_WORKFORCE_REASONING_EFFORT` | provider default | `low` / `medium` / `high` for reasoning models such as gpt-oss |
| `AI_WORKFORCE_RETRIEVAL` | `hybrid` | `bm25` · `dense` · `hybrid` |
| `AI_WORKFORCE_EMBEDDINGS` / `…_EMBEDDING_MODEL` | `hashing` | `hashing` (offline) or `provider` |
| `AI_WORKFORCE_JUDGE` / `…_JUDGE_MODEL` / `…_JUDGE_STRICT` | `lexical` / planner model / `false` | Grounding judge: `off` · `lexical` · `llm`. Strict mode makes the judge gating |
| `AI_WORKFORCE_WRITER` | `extractive` | `extractive` or `abstractive` (generate, then verify) |
| `AI_WORKFORCE_EXTENDED_TOOLS` | `true` | Registers `data.analyze` and `task.create` |
| `AI_WORKFORCE_MEMORY` | `adaptive` | `bm25` or `adaptive` recall |
| `AI_WORKFORCE_DB` / `_OUTBOX` / `_TASKS` | `data/…` | Storage paths (gitignored) |
| `AI_WORKFORCE_API_TOKEN` | empty | Optional bearer token for write routes |
| `AI_WORKFORCE_AUTO_APPROVE` | `false` | **Tests only.** Never enable for a demo |
| `AI_WORKFORCE_HOST` / `_PORT` | `127.0.0.1` / `8000` | Server bind address |

Full list: [docs/SYSTEM_DESIGN.md §18](docs/SYSTEM_DESIGN.md#18-configuration-reference).
</details>

<details>
<summary><b>CLI</b></summary>

```bash
workforce serve [--host H] [--port P] [--reload]     # API + console
workforce run "OBJECTIVE" [--no-message] [--approve] [--source "TEXT"]
workforce demo                                       # scripted end-to-end demonstration
workforce list | workforce show RUN_ID | workforce metrics
workforce eval [--dry-run] [--output DIR] [--repeats N] [--limit N] \
               [--conditions b0,b1,p-m,p] [--dataset PATH] [--rescore DIR]
```
</details>

<details>
<summary><b>REST API (main routes)</b></summary>

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/runs` | Create (and start) a run |
| `GET` | `/api/runs` · `/api/runs/{id}` | List runs · inspect one run with plan, outputs, and events |
| `GET` | `/api/runs/{id}/trace` · `/api/runs/{id}/stream` | Span trace · live SSE stream |
| `POST` | `/api/runs/{id}/approval` | Approve or reject one waiting step: `{"step_id": "...", "approved": true}` |
| `POST` | `/api/runs/{id}/cancel` · `/replay` · `/feedback` | Cancel · replay · 👍/👎 |
| `GET` | `/api/approvals` | Approvals inbox |
| `GET`/`POST` | `/api/knowledge/...` | Collections, documents, ingestion, search |
| `GET`/`POST` | `/api/memory` · `/api/memory/search` | Lessons and recall |
| `GET`/`PUT` | `/api/policy` | Read or update policy |
| `POST` | `/api/guardrails/scan` | Scan text for injection, PII, and secrets |
| `GET` | `/api/evaluations` · `/api/cases` · `/api/tools` | Benchmarks · case studies · tool registry |
| `GET` | `/health` · `/metrics` | Health · Prometheus metrics |

Interactive docs at `/docs`. Guide: [docs/API.md](docs/API.md).
</details>

<details>
<summary><b>Python SDK (five lines)</b></summary>

```python
from ai_workforce import Workforce

team = Workforce()
run = team.delegate("Research an AI support pilot and prepare a brief", send_message=False)
print(run.status.value, run.result["review"]["quality_score"])
```
</details>

<details>
<summary><b>Project layout</b></summary>

```text
ai-workforce-capstone/
├── src/ai_workforce/
│   ├── orchestrator.py   state machine, budgets, locks, replanning, approval
│   ├── agents.py         manager, planner + validator, critic
│   ├── tools.py          6 registered tools with strict Pydantic schemas
│   ├── retrieval.py      BM25 + dense + RRF + MMR hybrid search
│   ├── knowledge.py      persistent knowledge base, chunking, ingestion
│   ├── judge.py          lexical and LLM-as-judge grounding
│   ├── guardrails.py     prompt-injection, PII, and secret scanning; redaction
│   ├── policy.py         policy-as-code engine
│   ├── telemetry.py      spans, token/cost metering, Prometheus
│   ├── evaluation.py     4 conditions × 2 datasets, scoring, rescoring
│   ├── llm.py            demo and OpenAI-compatible providers
│   ├── db.py             SQLite repository and atomic transitions
│   ├── demo_corpus.py    case studies and demo knowledge bases
│   ├── app.py · cli.py · sdk.py
│   ├── web/              built React console (served at /)
│   └── static/           classic v2 dashboard (served at /classic)
├── web/                  React 19 + TypeScript + Vite + Tailwind source
├── datasets/             versioned evaluation datasets
├── scripts/              FinQA builder, case-study runner, evidence and report scripts
├── tests/                112 tests (unit, workflow, API, concurrency, evaluation, v3 platform)
├── artifacts/            evaluation runs, evidence, reports
└── docs/                 design, evaluation, case studies, demo guide, safety, operations
```
</details>

---

## 12. External code, models, and services

| Type | Name | Used for | License / terms |
|---|---|---|---|
| Model service | **ASU Voyager** (OpenAI-compatible API) | Hosting all live models below | ASU research computing |
| LLM | `gpt-oss-120b` | Planner, abstractive writer, reflection | Apache 2.0 (open weights) |
| LLM | `qwen3-30b-a3b` | Grounding judge (about 1 s per claim) | Apache 2.0 |
| Embeddings | `qwen3-embedding-4b` | Dense retrieval vectors | Apache 2.0 |
| Dataset | **FinQA** (Chen et al., EMNLP 2021), commit `0f16e28` | 30-case public benchmark subset | MIT |
| Backend libraries | FastAPI, Uvicorn, Pydantic v2, python-dotenv, rank-bm25 (with NumPy) | API, validation, configuration, BM25 | MIT / BSD / Apache 2.0 |
| Frontend libraries | React 19, React Router, TanStack Query, Recharts, Tailwind CSS v4, Vite, TypeScript, lucide-react, cmdk, sonner, clsx | Console UI | MIT / ISC |
| Dev tools | pytest, pytest-cov, httpx, ruff, Playwright (screenshot capture only, not a dependency) | Testing, linting, screenshots | MIT / Apache 2.0 |
| AI assistants | GitHub Copilot coding agent (CI fix, commit [`69adf90`](https://github.com/jadhav-kunal/ai-workforce-capstone/commit/69adf90)); Claude Code (README/documentation refresh) | Development assistance | — |
| Methods (cited, re-implemented) | ReAct, Reflexion, AutoGen, Reciprocal Rank Fusion, Maximal Marginal Relevance, NIST AI RMF | Design references | See [docs/SYSTEM_DESIGN.md §23](docs/SYSTEM_DESIGN.md#23-references) |

All case-study organisations, people, figures, and email addresses are **fictional**. No real messages are ever sent: delivery is a local, clearly labelled simulated outbox.

---

## 13. Documentation map

| Start here | Then go deeper |
|---|---|
| 📘 [**System design guide**](docs/SYSTEM_DESIGN.md): architecture, control loop, components, threat model, ADRs | 🏗️ [Architecture summary](docs/ARCHITECTURE.md) · 🔌 [API guide](docs/API.md) |
| 🧪 [**Evaluation**](docs/EVALUATION.md): protocol, conditions, datasets, metrics, threats to validity | 📊 [Live results](artifacts/evaluation/final-live-gpt-oss-120b/summary.md) · [Offline results](artifacts/evaluation/final-offline/summary.md) |
| 🏢 [**Case studies**](docs/CASE_STUDIES.md): three real-world problems with hand-checkable answers | 🎤 [Live demo guide](docs/DEMO_GUIDE.md) · [Short demo script](docs/DEMO_SCRIPT.md) |
| 🛡️ [**Safety, ethics, and threat model**](docs/SAFETY_AND_ETHICS.md) | ♿ [Accessibility](docs/ACCESSIBILITY.md) · 🛠️ [Operations runbook](docs/OPERATIONS.md) |
| 📋 [Product requirements](docs/PRODUCT_REQUIREMENTS.md) · [Project plan](docs/PROJECT_PLAN.md) | 🔗 [Traceability matrix](docs/TRACEABILITY.md) · ✅ [Submission checklist](docs/SUBMISSION_CHECKLIST.md) |
| 📝 [Capstone report](docs/CAPSTONE_REPORT.md) | 🗂️ [Issue drafts](docs/GITHUB_ISSUE_DRAFTS.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) |

---

## 14. Troubleshooting

| Problem | Fix |
|---|---|
| `workforce: command not found` | Activate the environment (`source .venv/bin/activate`) and rerun `pip install -e .` |
| Port 8000 already in use | `workforce serve --port 8010`, or find the old process with `lsof -nP -iTCP:8000 -sTCP:LISTEN` |
| `OPENAI_API_KEY` error | Set `AI_WORKFORCE_PROVIDER=demo` for offline mode, or provide a valid key |
| Run stuck at **Needs approval** | That's the safety gate working. Approve or reject it on the run page or in **Approvals** |
| Console shows a blank page | The bundle is missing. Run `make web` (Node 20+) or reinstall with `pip install -e .` |
| Want a clean demo database | `AI_WORKFORCE_DB=/tmp/aw-demo.db workforce serve` |
| SQLite "database is locked" | Stop duplicate server processes |

---

<div align="center">

**MIT License** · see [LICENSE](LICENSE)

This is an educational prototype, not a production service. It is not intended for high-impact decisions such as hiring, lending, healthcare, admissions, or legal matters.

</div>
