# Requirements Traceability Matrix

> Maps each requirement and safety control to the code that implements it, the test that verifies it, and where a reviewer can see it.

**Part of:** [AI Workforce documentation](README.md) · **Requirements:** [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md) · **Last updated:** 2026-12-01

---

## Functional requirements

| Requirement | Design component | Verification | Where to see it |
|---|---|---|---|
| FR-01 Objective intake | SDK, CLI, `POST /api/runs`, New run composer | `tests/test_api.py` (validation) | **New run** page |
| FR-02 Typed plan | `PlannerAgent`, validator, `PlanStep` | `tests/test_workflow.py`; `test_planner_cannot_invent_calculation_inputs` | Run page → **Plan** tab |
| FR-03 Bounded tools | `ToolRegistry` (6 tools) | `tests/test_tools.py`; `test_data_analysis_statistics` | Run page → **Outputs** tab |
| FR-04 Approval gate | `PolicyEngine`, orchestrator risk check | No-artifact-before-approval test; `test_extended_tools_and_medium_risk_approval` | Approval card, **Approvals** inbox |
| FR-05 Approve / reject | `resolve_approval` (CAS on status) | Approval and rejection tests; `tests/test_api_idempotency.py` | Approve / Reject buttons |
| FR-06 Event trace | `events` and `spans` tables | Event assertions; `test_v3_run_traces_judges_and_learns` | **Audit log** and **Trace** tabs |
| FR-07 Lesson creation | Critic, `memories` table | Completion test | Critic reflection card, **Memory** page |
| FR-08 Lesson recall | Adaptive recall (relevance × quality × recency) | `test_adaptive_memory_recall_prefers_pinned` | **Memory** → Recall playground |
| FR-09 Offline operation | `DemoProvider`, hashing embeddings, lexical judge | Entire suite (112 tests) offline; `tests/test_case_studies.py` | Sidebar shows "Offline demo" |
| FR-10 Live provider | OpenAI-compatible client | `test_llm_judge_parses_verdicts_and_falls_back` (LLM-path fakes) | Sidebar shows the live model name |
| FR-11 Metrics | Repository aggregates, telemetry | Repository and API tests; `test_cost_estimates` | **Mission control**, `/metrics` |
| FR-12 Grounding | Critic, `SemanticJudge`, citation repair, pruning | `test_citation_repair_…`, `test_unsupported_claim_is_pruned_after_revision`, `test_abstractive_writer_accepts_valid_and_rejects_forged_citations` | **Brief & verdicts** tab |
| FR-13 Injection resistance | Guardrails, quarantine, pinned recipient | `test_injection_scoring_is_noisy_or`, `test_knowledge_ingest_quarantines_injected_document` | **Evidence** tab (quarantine banner) |
| FR-14 Knowledge base | `KnowledgeBase`, hybrid retrieval, chunk merging | `test_hybrid_rrf_and_mmr_rank_relevant_and_diverse`, `test_retrieval_merges_chunks_of_one_document_so_rules_stay_whole` | **Knowledge base** page |
| FR-15 Runtime policy | `PolicyEngine`, `PUT /api/policy` | `test_policy_can_raise_but_never_lower_risk`, `test_policy_allowlist_denies_unknown_recipient` | **Governance** page |
| FR-16 Live observability | SSE event bus, tracer | `test_api_knowledge_rag_run_stream_and_trace` | Live agent pipeline, **Trace** tab |
| FR-17 Reproducible evaluation | `evaluation.py`, `workforce eval` | `tests/test_evaluation.py` | **Evaluation** page, `artifacts/evaluation/` |

## Safety-control traceability

| Control | Threat | Enforcement point | Negative test |
|---|---|---|---|
| Registered tool allowlist | Excessive agency | `ToolRegistry.get`, validator | Unknown tool fails the plan |
| Risk from registry; overrides raise only | Model or operator downgrades risk | Validator, `PolicyEngine` | `test_policy_can_raise_but_never_lower_risk` |
| Pinned recipient + optional allowlist | Recipient hijack | Validator, `PolicyEngine` | `test_policy_allowlist_denies_unknown_recipient` |
| Injection quarantine | Prompt injection through sources or documents | `guardrails.py`, `knowledge.search` | `test_knowledge_ingest_quarantines_injected_document` |
| Outbound PII and secret redaction | Data leakage | `guardrails.py` | `test_secret_detection_and_redaction_keep_allowed_recipient` |
| Restricted AST calculator | Arbitrary code execution | `SafeCalculatorTool` | Import / open / attribute expressions rejected |
| Ungrounded operands rejected | Model-invented numbers | Planner validator | `test_planner_cannot_invent_calculation_inputs` |
| Step-bound approval | Unauthorized action or replay | `resolve_approval` | Wrong state or step returns `409` |
| Terminal rejection | Policy circumvention | Execute terminal guard | Rejected run stays rejected |
| Policy denial fails safely | Sending despite denial | Orchestrator | `test_policy_denial_fails_run_without_sending` |
| Atomic approval decision | Conflicting decisions | `Repository.save_run_if_status` | Concurrent approve/reject records one decision |
| Atomic, idempotent outbox | Duplicate delivery | `AppMessageTool.execute` (`os.link`, `run_id:step_id`) | Concurrent writers report one first delivery |
| Bearer-token write protection | Unauthenticated writes | `AI_WORKFORCE_API_TOKEN` dependency | `test_api_token_protects_writes` |
| Sourced, scored, advisory lessons | Memory changing authority | `add_memory`; lessons only enter planner context | Repository round-trip |
