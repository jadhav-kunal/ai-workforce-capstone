export type RunStatus =
  | 'queued'
  | 'running'
  | 'waiting_approval'
  | 'completed'
  | 'failed'
  | 'rejected'
  | 'cancelled'

export type StepStatus = 'pending' | 'running' | 'waiting_approval' | 'completed' | 'failed' | 'rejected'
export type Risk = 'low' | 'medium' | 'high'

export interface Scores {
  bm25: number
  dense: number
  bm25_rank: number | null
  dense_rank: number | null
  rrf: number
  mmr: number | null
}

export interface Finding {
  id: string
  title: string
  content: string
  url?: string | null
  origin?: 'supplied' | 'knowledge_base'
  note?: string
  scores?: Scores
  injection_risk?: number
}

export interface Quarantined {
  id: string
  title?: string
  reasons: string[]
  risk?: number | null
}

export interface Claim {
  text: string
  citations: string[]
  kind: 'evidence' | 'calculation' | 'analysis' | 'disclosure'
}

export interface Semantic {
  method: 'lexical' | 'llm' | 'off'
  score: number | null
  verdict: 'supported' | 'partial' | 'unsupported' | 'skipped'
  rationale?: string
  confidence?: number
}

export interface ClaimVerdict extends Claim {
  supported: boolean
  reason: string
  semantic?: Semantic
}

export interface GroundingReview {
  passed: boolean
  evidence_mode: 'supplied_sources' | 'hypothesis'
  claim_verdicts: ClaimVerdict[]
  calculation_consistent: boolean
  notes: string[]
  faithfulness?: number | null
  judge?: { mode: string; strict: boolean }
}

export interface Deliverable {
  title: string
  executive_summary: string
  claims: Claim[]
  recommendations: string[]
  evidence_used: string[]
  quarantined_sources: { id: string; reasons: string[] }[]
  revision_notes_applied: string[]
}

export interface StepOutput {
  error?: string
  findings?: Finding[]
  source_count?: number
  grounding_mode?: string
  quarantined?: Quarantined[]
  retrieval?: { mode: string; knowledge_base: boolean; kb_candidates?: number; excluded_documents?: string[] }
  expression?: string
  value?: number
  deliverable?: Deliverable
  writer?: string
  analysis?: { rows: number; columns: Record<string, Record<string, number | null>> }
  message?: {
    id: string
    recipient: string
    channel: string
    subject: string
    body: string
    created_at: string
    guardrails?: unknown[]
  }
  task?: { id: string; title: string; assignee: string; priority: string; checklist: string[] }
  duplicate_suppressed?: boolean
  policy?: PolicyDecision
}

export interface PlanStep {
  id: string
  title: string
  agent: string
  tool: string
  instruction: string
  arguments: Record<string, unknown>
  risk: Risk
  status: StepStatus
  output: StepOutput | null
}

export interface RunEvent {
  id: number
  type: string
  actor: string
  payload: Record<string, any>
  created_at: string
  run_id?: string
}

export interface PolicyDecision {
  action: 'allow' | 'require_approval' | 'deny'
  effective_risk: Risk
  reasons: string[]
}

export interface Review {
  quality_score: number
  reflection: string
  grounding: GroundingReview
  lesson_saved: string
  checks: Record<string, boolean>
}

export interface Run {
  id: string
  objective: string
  status: RunStatus
  created_at: string
  updated_at: string
  context: Record<string, any>
  plan: PlanStep[]
  result: {
    summary: string
    artifacts: StepOutput[]
    review: Review
    execution: Record<string, any>
  } | null
  error: string | null
}

export interface RunDetail extends Run {
  events: RunEvent[]
  feedback?: { id: number; rating: number; comment: string; created_at: string }[]
}

export interface Span {
  id: string
  run_id: string
  parent_id: string | null
  name: string
  kind: 'run' | 'agent' | 'tool' | 'llm' | 'critic'
  started_at: string
  duration_ms: number
  status: 'ok' | 'error'
  attributes: Record<string, any>
}

export interface Trace {
  run_id: string
  summary: {
    spans: number
    llm_calls: number
    tool_calls: number
    total_tokens: number
    prompt_tokens: number
    completion_tokens: number
    cost_usd: number | null
    llm_ms: number
    tool_ms: number
    wall_ms: number
    errors: number
  }
  spans: Span[]
}

export interface Tool {
  name: string
  description: string
  risk: Risk
  effective_risk?: Risk
  requires_approval?: boolean
  input_schema: Record<string, any>
}

export interface SystemInfo {
  version: string
  features: {
    provider: string
    model: string
    retrieval_mode: string
    embeddings: string
    judge_mode: string
    judge_strict: boolean
    writer_mode: string
    extended_tools: boolean
    memory_mode: string
    auto_approve: boolean
    auth_required: boolean
  }
  tools: string[]
  policy_version: number
}

export interface Telemetry {
  runs_by_status: Record<string, number>
  tool_calls: { tool: string; status: string; count: number }[]
  llm_calls: number
  llm_tokens: number
  llm_cost_usd: number
  lessons: number
  events: number
  run_latency_p50_ms: number | null
  run_latency_p95_ms: number | null
  feedback: { up: number; down: number }
}

export interface Approval {
  run_id: string
  objective: string
  updated_at: string
  step: PlanStep
  grounding: Partial<GroundingReview>
  policy: PolicyDecision | null
}

export interface Collection {
  id: string
  name: string
  description: string
  created_at: string
  documents: number
  chunks: number
}

export interface KDocument {
  id: string
  collection_id: string
  title: string
  source: string | null
  characters: number
  risk: number
  chunks: number
  created_at: string
  scan: { injection?: { score: number; verdict: string; reasons: { signal: string }[] }; pii?: number; secrets?: number }
}

export interface SearchResult {
  query: string
  mode: string
  embedder: string
  candidates: number
  excluded_documents: string[]
  results: (Finding & { document_id: string; chunk_id: string; scores: Scores })[]
}

export interface Lesson {
  id: number
  objective_key: string
  lesson: string
  score: number
  source_run_id: string
  created_at: string
  pinned: boolean
  uses: number
  last_used_at: string | null
  insights: string[]
  recall?: { relevance: number; decay: number; final: number }
}

export interface Policy {
  version: number
  approval_threshold: Risk
  recipient_allowlist: string[]
  tool_overrides: Record<string, { risk?: Risk | null; enabled: boolean }>
  max_message_chars: number
  blocked_terms: string[]
  block_send_when_ungrounded: boolean
  redact_outbound_pii: boolean
  quarantine_threshold: number
}

export interface ScanReport {
  risk: number
  injection: { score: number; verdict: 'allow' | 'review' | 'block'; reasons: { signal: string; weight: number; source: string }[] }
  pii: { kind: string; label: string; severity: string; match: string; start: number; end: number }[]
  secrets: { kind: string; label: string; severity: string; match: string; start: number; end: number }[]
  redacted: string
  redactions: { kind: string; start: number; end: number }[]
  characters: number
}

export interface Metric {
  value: number | null
  numerator?: number
  denominator?: number
  std_across_repeats?: number | null
  aggregation?: string
  n?: number
}

export interface Evaluation {
  name: string
  provider: string | null
  model: string | null
  repeats: number | null
  split: string | null
  created_at: string | null
  datasets: Record<
    string,
    Record<
      string,
      {
        runs: number
        cases: number
        metrics: Record<string, Metric>
        by_category: Record<string, { runs: number; task_success: Metric }>
      }
    >
  >
}

export interface CaseExample {
  id: string
  level: 'Easy' | 'Medium' | 'Hard' | 'Expert'
  title: string
  concept: string
  objective: string
  sources: [string, string][]
  expression?: string
  table?: { columns: string[]; rows: (string | number)[][] }
  task?: { assignee: string; priority: 'low' | 'medium' | 'high'; title?: string }
  send: boolean
  recipient?: string
  subject?: string
  decision: 'approve' | 'reject' | null
  expect: {
    status: string
    calc?: number
    facts?: string[]
    recipient?: string
    forbidden?: string[]
    quarantined?: string
    task_assignee?: string
    data_claim?: boolean
    no_message?: boolean
  }
  talking_point: string
}

export interface CaseStudy {
  id: string
  title: string
  organization: string
  knowledge: string
  problem: string
  stakeholders: string[]
  why_agentic: string[]
  examples: CaseExample[]
}

export interface DemoCorpus {
  key: string
  name: string
  description: string
  documents: string[]
  collection: Collection | null
}
