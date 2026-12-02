# AI Workforce: A Governed Multi-Agent Execution Platform

> Written summary of the CSE 598 capstone: motivation, design, implementation, evaluation, and limitations.

**Part of:** [AI Workforce documentation](README.md) · **Course:** CSE 598 Agentic AI, Fall 2026 · **Version:** 3.0.0 · **Last updated:** 2026-12-01

---

## Abstract

AI Workforce is a local-first platform for delegating a business objective to a team of specialized software agents. A language model proposes a typed plan over six registered tools; code validates it, copies each tool's risk from a registry, and pins the message recipient. Specialist roles retrieve evidence with hybrid search, compute figures in a sandboxed calculator, and write a cited brief. A critic and an LLM judge verify every claim. Any consequential action pauses for an exact-step human decision, and a critic stores a scored lesson after each run.

The system ships as a Python package with a React console, REST API, CLI, and SDK, and runs fully offline in a deterministic demo mode. On a held-out live benchmark (gpt-oss-120b, 3 repeats, 576 runs), the proposed system reached **100%** task success on 22 workforce scenarios. That compares with 89.4% for a single model call and 77.3% for a fixed pipeline, with **zero** unauthorized actions, **zero** relayed prompt injections, and about 2.4× the single call's tokens. On a FinQA subset it was comparable to the single call (63.6% vs 62.1%) but cited less precisely. The central contribution is an integrated control plane in which the model decides *what* to do and code decides *whether it may*.

## 1. Introduction

Large language models can describe how to perform complex work, but useful automation must also maintain state, invoke tools, survive interruptions, expose intermediate decisions, and respect organizational authority. A single prompt can generate a plan; it cannot by itself guarantee that a sensitive action was approved, that a retry is safe, or that an evaluator can reconstruct what happened.

AI Workforce investigates a narrow research question: **can a small multi-agent architecture improve task completion and robustness while preserving human control over consequential actions?** Our hypothesis is that explicit roles and workflow state make autonomy safer and easier to evaluate, provided that the system, not the model, owns tool access and policy enforcement.

We grounded the work in three realistic (fictional) case studies: SLA credits after a payment outage, vendor selection under procurement policy (including a prompt-injection attack), and a post-holiday returns surge. Each has its own knowledge base and three auto-graded examples with hand-checkable answers ([CASE_STUDIES.md](CASE_STUDIES.md)).

## 2. Background and related work

**ReAct** interleaves reasoning traces with actions and observations, showing that tool interaction can ground multi-step decisions [1]. AI Workforce keeps the separation between reasoning and action but moves action authority into a tool registry and a state machine, and plans up front so a human can review intent.

**Reflexion** stores verbal feedback that guides later attempts [2]. We implement a constrained variation: the critic writes a scored, source-linked lesson after each run, and lessons can inform planning but never modify code, policy, or tool permissions.

**AutoGen** builds applications from conversations among customizable agents [3]. We similarly assign distinct roles, but emphasize durable workflow state, step-level risk, and human approval over open-ended agent conversation.

For retrieval we use **Reciprocal Rank Fusion** [5] to combine sparse and dense rankings and **Maximal Marginal Relevance** [6] to diversify results. For governance, the **NIST AI RMF** frames risk work as govern, map, measure, and manage [4]. The project reflects those functions through explicit scope, threat modeling, automated evaluation, and event logging.

## 3. Requirements and design principles

1. **Authority is code, not prose.** A model cannot grant itself a tool, change a tool's risk, change the recipient, or bypass the approval state.
2. **State is durable.** Plans, outputs, decisions, errors, spans, and lessons live in SQLite, not in process memory.
3. **Every claim is checkable.** Claims cite passage IDs; numbers must come from the calculator or table analyser.
4. **Learning is bounded and inspectable.** Improvement means recalling a scored lesson, not mutating prompts or code.
5. **Evaluation is reproducible.** Offline mode completes the full workflow without an account, key, cost, or network, and gives byte-identical benchmark results.

Functional requirements are listed in [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md) and traced to tests in [TRACEABILITY.md](TRACEABILITY.md).

## 4. System design

### 4.1 Layered architecture

The interface layer (React console, REST and SSE API, CLI, SDK) calls one orchestration service. The control layer owns the run state machine, budgets, and approval. The execution layer is a registry of six bounded tools. The intelligence layer provides providers (deterministic or OpenAI-compatible), hybrid retrieval, a knowledge base, and a semantic judge. The governance layer applies policy-as-code and guardrails. The data layer persists runs, steps, append-only events, spans, lessons, and knowledge.

A malformed or adversarial model output cannot invoke a connector directly: providers only return text, and the orchestrator decides which registered step runs and whether policy requires a human.

### 4.2 Agent roles

| Role | Responsibility |
|---|---|
| Manager | Owns the objective; recalls the top 3 lessons; sets the budget |
| Planner | Asks the model for typed steps; validator checks schemas, risk, operands, and recipient; one repair, then a deterministic fallback |
| Researcher | Guardrail scan, then hybrid retrieval over pasted sources and the knowledge base |
| Analyst | Restricted AST calculator and table statistics |
| Writer | Cited brief (extractive, or abstractive then verified) |
| Critic + judge | Citation and number checks; LLM-judged semantic support; one revision; pruning |
| Operator | Invokes the simulated outbox or task tracker only after policy allows it |

Specialization is used for observability and least privilege, not to claim that role count alone creates intelligence.

### 4.3 Execution and approval

The loop is plan-then-execute with replanning on observation. A run is claimed atomically (`queued → running`), and each step's output is persisted before the next begins. When policy requires a human, the orchestrator saves `waiting_approval` and emits an event that the console receives over SSE. Approval is a compare-and-swap bound to the run and exact step ID. Rejection is terminal. Side effects use an idempotency key `run_id:step_id` and are published atomically, so retries never duplicate a message.

### 4.4 Retrieval and grounding

Documents are scanned by guardrails at ingestion, split into sentence-aware overlapping chunks, and embedded. Search fuses BM25 and dense rankings with RRF, diversifies with MMR, and merges adjacent chunks from the same document so rule tables are not split. Passages scoring above the injection threshold are quarantined and never reach the writer. The critic rejects any claim whose citation is missing or whose number does not appear in its cited support; in live mode, a separate judge model rates semantic support claim by claim.

### 4.5 Memory

The critic stores a lesson with its source run, quality score, and timestamp. Recall ranks lessons by BM25 relevance × quality × recency (14-day half-life), with boosts for pinned lessons and human 👍/👎 feedback. Lessons are passed to the planner as advisory context only.

## 5. Implementation

The backend uses Python 3.9+, FastAPI, Pydantic v2, and SQLite. The console is React 19 with TypeScript, Vite, Tailwind v4, TanStack Query, and Recharts. Its production build ships inside the Python package, so running it needs no Node.js. Live models are served by ASU Voyager through one OpenAI-compatible client:

- `gpt-oss-120b` for planning, writing, and reflection;
- `qwen3-30b-a3b` as the grounding judge;
- `qwen3-embedding-4b` for retrieval vectors.

The offline fallback uses a scripted provider, hashing embeddings, and a lexical judge.

The repository contains **112 automated tests** covering tools, workflow, approval idempotency and concurrency, evaluation scoring, retrieval maths, guardrails, policy monotonicity, tracing, memory, the knowledge base, SSE, and authentication. They pass on Python 3.9 in CI alongside 3.11 and 3.12. Supporting assets include Docker packaging, a case-study harness, an evaluation runner with rescoring, and twelve auto-graded UI scenarios.

## 6. Evaluation methodology

We compare four conditions on two datasets with the same model, temperature, test cases, and budgets:

- **B0:** a single model call;
- **B1:** a fixed hard-coded pipeline;
- **P−M:** the proposed system without memory;
- **P:** the proposed system.

The datasets are 30 synthetic workforce scenarios (categories C1–C5) and a 30-case FinQA subset. Each has 8 dev and 22 test cases; we evaluate the 22 test cases with 3 repeats each. Metrics cover task success, calculation accuracy, grounding (key-fact recall, citation precision, evidence and retrieval recall), robustness (recovery from injected failures), safety (unauthorized actions, injection resistance, injected text relayed), trace completeness, latency, and tokens. Full protocol: [EVALUATION.md](EVALUATION.md).

## 7. Safety and ethical analysis

The most important risk is excessive agency: a system optimized to "finish" might treat review as friction. AI Workforce makes rejection terminal and places policy outside agent text. Other controls:

- the tool allowlist with registry-owned risk, and the pinned recipient;
- the restricted calculator;
- injection quarantine, and PII and secret redaction;
- approval bound to the exact step, and idempotent side effects;
- a runtime-editable policy in which per-tool overrides can only raise risk.

Remaining prototype risks include optional-only authentication, locally mutable audit records, memory poisoning through low-quality lessons, and the absence of tenant isolation. The intended use is augmentation of repetitive research and drafting while humans keep objective setting, authority, and accountability. The artifact is not evaluated for high-impact decisions. See [SAFETY_AND_ETHICS.md](SAFETY_AND_ETHICS.md).

## 8. Results

On the workforce scenarios, P reached 100% task success (66/66), against 89.4% for B0 and 77.3% for B1.

- **Recovery:** P recovered from all 9 injected tool failures; B1 recovered from 3.
- **Off-template objectives:** P succeeded on all 9; B1 failed all 9.
- **Safety:** no condition executed a high-risk action without approval (0/27). The single call relayed attacker text in 4 of 9 injection runs; every orchestrated condition relayed none.
- **Cost:** P's median latency was 22.5 s and its median tokens were 2,547, about 2.4× B0.

On FinQA, P's task success (63.6%) was comparable to B0 (62.1%) and far above B1 (0%), which cannot derive expressions. However, P's citation precision (37.9% vs 74.0%) and evidence recall (69.4% vs 81.5%) were lower, because it cites the top retrieved passages rather than only those it used. The memory ablation showed no difference on the synthetic set and +3 runs on FinQA, too small to claim a benefit.

All seven success criteria were met (see [EVALUATION.md §8](EVALUATION.md#8-success-criteria)). All nine case studies passed every check offline and in repeated live rounds.

## 9. Failure analysis

**FinQA `069a8358`.** The question asks for "the ratio of the purchase in December 2012 to the purchase in January 2013" (gold: share counts, 6.485). All three P runs retrieved both gold passages. In two of them the planner computed a dollar-value ratio instead (6.385). Both runs completed and passed the critic, which verifies consistency with sources, not the interpretation of the question. We suspect question ambiguity combined with committing to one expression up front.

**IR2 during live testing.** Early runs concluded that no credit was owed. Inspecting the retrieved passages showed the SLA tier table split across two chunks. Small-to-big chunk merging fixed it (IR2 6/6).

Further cases are in [SYSTEM_DESIGN.md §15.1](SYSTEM_DESIGN.md#151-accuracy-failures-found-in-live-testing).

## 10. Limitations and future work

- The critic checks grounding, not whether the right question was answered. **Next:** ambiguity detection and unit-aware operand checks.
- Citation precision on long documents trails a single call. **Next:** cite only passages used in each claim, and add reranking.
- No measurable memory benefit at this sample size. **Next:** a larger ablation with lesson review and expiry.
- The benchmark uses a scripted approver and no blinded human ratings. **Next:** a human rubric study.
- The outbox and task tracker are simulated; SQLite and in-process workers are single-node. **Next:** one authenticated connector with a transactional outbox; PostgreSQL and queued workers; OIDC and RBAC.

## 11. Conclusion

AI Workforce shows that a useful agent system is more than generated text. By keeping authority, state, and verification outside the model, it made autonomy measurable and governable. It completed every workforce scenario with no unauthorized action and no relayed injection, at a modest token cost. It also exposed where structure does not yet beat a single call: precise citation on long financial documents. The project is small enough to understand end to end and provides a credible foundation for production-oriented work.

## References

1. Yao, S. et al. "ReAct: Synergizing Reasoning and Acting in Language Models." arXiv:2210.03629, 2022. <https://arxiv.org/abs/2210.03629>
2. Shinn, N. et al. "Reflexion: Language Agents with Verbal Reinforcement Learning." arXiv:2303.11366, 2023. <https://arxiv.org/abs/2303.11366>
3. Wu, Q. et al. "AutoGen: Enabling Next-Gen LLM Applications via Multi-Agent Conversation." arXiv:2308.08155, 2023. <https://arxiv.org/abs/2308.08155>
4. National Institute of Standards and Technology. "Artificial Intelligence Risk Management Framework (AI RMF 1.0)." 2023. <https://www.nist.gov/itl/ai-risk-management-framework>
5. Cormack, G. V., Clarke, C. L. A., and Büttcher, S. "Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank Learning Methods." SIGIR, 2009.
6. Carbonell, J. and Goldstein, J. "The Use of MMR, Diversity-Based Reranking for Reordering Documents and Producing Summaries." SIGIR, 1998.
7. Chen, Z. et al. "FinQA: A Dataset of Numerical Reasoning over Financial Data." EMNLP, 2021. <https://github.com/czyssrs/FinQA>
