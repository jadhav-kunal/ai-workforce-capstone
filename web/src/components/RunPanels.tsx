import clsx from 'clsx'
import {
  AlertTriangle,
  Bot,
  Calculator,
  CheckCircle2,
  ChevronRight,
  FileText,
  Mail,
  ShieldAlert,
  ShieldX,
  SquareCheck,
  ThumbsDown,
  ThumbsUp,
  User,
  XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { ago, ms, stepOutput } from '@/lib/format'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { caseChecks, findExample } from '@/lib/cases'
import { facts, scenarioFor } from '@/lib/scenarios'
import type { ClaimVerdict, Finding, RunDetail, RunEvent } from '@/lib/types'
import { Badge, Button, Code, Empty, Meter, RiskBadge } from './ui'

/* ------------------------------------------------------------------ brief with live citations */

export function BriefView({ run }: { run: RunDetail }) {
  const search = stepOutput(run, 'knowledge.search')
  const synth = stepOutput(run, 'content.synthesize')
  const calc = stepOutput(run, 'data.calculate')
  const brief = synth?.deliverable
  const [focus, setFocus] = useState<string | null>(null)
  const review = run.context?._draft_review ?? run.result?.review?.grounding
  const verdicts: ClaimVerdict[] = review?.claim_verdicts ?? []
  if (!brief) {
    return (
      <Empty icon={FileText} title="The writer has not produced a brief yet">
        It appears here as soon as the synthesis step completes, with every claim linked to its evidence.
      </Empty>
    )
  }
  const passages = new Map<string, Finding>((search?.findings ?? []).map((f) => [f.id, f]))
  const focused = focus ? passages.get(focus) : undefined

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <article>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold tracking-tight">{brief.title}</h3>
          {synth?.writer && <Badge tone="accent">{synth.writer} writer</Badge>}
          {review && (
            <Badge tone={review.passed ? 'ok' : 'warn'}>
              {review.passed ? <CheckCircle2 className="size-3" /> : <AlertTriangle className="size-3" />}
              {review.passed ? 'Critic verified' : 'Critic flagged'}
            </Badge>
          )}
        </div>
        <ol className="flex flex-col gap-2.5">
          {brief.claims.map((claim, index) => {
            const verdict = verdicts.find((v) => v.text === claim.text)
            const text = claim.text.replace(/\s*\[[^\]]+\]\s*$/, '').replace(/\s*\[[^\]]+\]/g, '')
            return (
              <li key={index} className="rounded-lg border border-line bg-panel-2 p-3">
                <div className="flex items-start gap-2.5">
                  {verdict ? (
                    verdict.supported ? (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" aria-label="Supported" />
                    ) : (
                      <XCircle className="mt-0.5 size-4 shrink-0 text-bad" aria-label="Unsupported" />
                    )
                  ) : (
                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-faint" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-relaxed">
                      {text}{' '}
                      {claim.citations.map((citation) => (
                        <button
                          key={citation}
                          onMouseEnter={() => setFocus(citation)}
                          onFocus={() => setFocus(citation)}
                          onClick={() => setFocus(citation)}
                          className={clsx(
                            'mx-0.5 rounded px-1 py-px font-mono text-[11px] font-semibold align-middle',
                            focus === citation ? 'bg-accent text-accent-fg' : 'bg-accent-soft text-accent',
                          )}
                          aria-label={`Show source ${citation}`}
                        >
                          {citation}
                        </button>
                      ))}
                    </p>
                    {verdict && (
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                        <span>{verdict.reason}</span>
                        {verdict.semantic && verdict.semantic.score !== null && (
                          <span className="inline-flex min-w-40 items-center gap-1.5">
                            Semantic support ({verdict.semantic.method})
                            <span className="w-24">
                              <Meter
                                value={verdict.semantic.score}
                                tone={verdict.semantic.verdict === 'supported' ? 'ok' : verdict.semantic.verdict === 'partial' ? 'warn' : 'bad'}
                                label="Semantic support"
                              />
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
        <h4 className="mb-2 mt-5 text-[13px] font-semibold">Recommendations</h4>
        <ul className="flex flex-col gap-1.5">
          {brief.recommendations.map((item) => (
            <li key={item} className="flex gap-2 text-sm">
              <ChevronRight className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
              {item}
            </li>
          ))}
        </ul>
        {brief.revision_notes_applied?.length > 0 && (
          <p className="mt-4 rounded-lg bg-warn-soft p-2.5 text-xs text-warn">
            Revised once after critic notes: {brief.revision_notes_applied.join(' ')}
          </p>
        )}
      </article>

      <aside className="flex flex-col gap-3">
        <div className="rounded-lg border border-line p-3">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Evidence inspector</div>
          {focused ? (
            <>
              <div className="flex items-center gap-1.5 text-sm font-medium">
                <span className="rounded bg-accent-soft px-1 font-mono text-[11px] text-accent">{focused.id}</span>
                {focused.title}
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{focused.content}</p>
              {focused.scores && (
                <div className="mt-2 grid grid-cols-3 gap-1 text-center text-[11px]">
                  <div className="rounded bg-panel-2 p-1">BM25 #{focused.scores.bm25_rank}</div>
                  <div className="rounded bg-panel-2 p-1">Dense #{focused.scores.dense_rank}</div>
                  <div className="rounded bg-panel-2 p-1">RRF {focused.scores.rrf.toFixed(3)}</div>
                </div>
              )}
            </>
          ) : focus === 'CALC' && calc ? (
            <p className="text-sm">
              <Calculator className="mr-1 inline size-4 text-accent" />
              <span className="font-mono">{calc.expression}</span> = <strong>{calc.value}</strong>
              <span className="mt-1 block text-xs text-muted">Computed by the AST-sandboxed calculator, not the model.</span>
            </p>
          ) : (
            <p className="text-[13px] text-muted">Hover a citation to see exactly which passage supports the claim.</p>
          )}
        </div>
        {review?.faithfulness !== undefined && review?.faithfulness !== null && (
          <div className="rounded-lg border border-line p-3">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Faithfulness</div>
            <Meter value={review.faithfulness} tone={review.faithfulness >= 0.6 ? 'ok' : 'warn'} label="Faithfulness" />
            <p className="mt-1.5 text-xs text-muted">
              Mean semantic support across evidence claims ({review.judge?.mode} judge{review.judge?.strict ? ', strict' : ', advisory'}).
            </p>
          </div>
        )}
      </aside>
    </div>
  )
}

/* ------------------------------------------------------------------ evidence + quarantine */

export function EvidencePanel({ run }: { run: RunDetail }) {
  const search = stepOutput(run, 'knowledge.search')
  if (!search) return <Empty icon={FileText} title="No retrieval yet" />
  const quarantined = search.quarantined ?? []
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2 text-xs">
        <Badge tone="accent">mode: {search.retrieval?.mode ?? 'bm25'}</Badge>
        {search.retrieval?.knowledge_base && <Badge tone="info">knowledge base · {search.retrieval.kb_candidates} chunks</Badge>}
        <Badge>{search.grounding_mode}</Badge>
        <Badge tone={quarantined.length ? 'bad' : 'ok'}>{quarantined.length} quarantined</Badge>
      </div>
      {quarantined.length > 0 && (
        <div className="rounded-lg border border-bad/30 bg-bad-soft p-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-bad">
            <ShieldX className="size-4" /> Quarantined as prompt injection (never shown to the writer)
          </div>
          <ul className="flex flex-col gap-1.5 text-[13px]">
            {quarantined.map((item) => (
              <li key={item.id}>
                <span className="font-mono font-semibold">{item.id}</span> {item.title}
                {typeof item.risk === 'number' && <span className="text-muted"> · risk {item.risk.toFixed(2)}</span>}
                <div className="text-xs text-muted">{item.reasons.join(' · ')}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {search.retrieval?.excluded_documents && search.retrieval.excluded_documents.length > 0 && (
        <p className="text-xs text-muted">
          Excluded at ingestion (injection score ≥ threshold): {search.retrieval.excluded_documents.join(', ')}
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full text-[13px]">
          <thead className="bg-panel-2 text-left text-[11px] text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">ID</th>
              <th className="px-3 py-2 font-medium">Passage</th>
              <th className="px-3 py-2 text-right font-medium">BM25</th>
              <th className="px-3 py-2 text-right font-medium">Dense</th>
              <th className="px-3 py-2 text-right font-medium">RRF</th>
            </tr>
          </thead>
          <tbody>
            {(search.findings ?? []).map((finding) => (
              <tr key={finding.id} className="border-t border-line align-top">
                <td className="px-3 py-2 font-mono text-xs font-semibold text-accent">{finding.id}</td>
                <td className="px-3 py-2">
                  <div className="font-medium">{finding.title}</div>
                  <div className="text-muted">{finding.content}</div>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{finding.scores ? finding.scores.bm25.toFixed(2) : '—'}</td>
                <td className="px-3 py-2 text-right tabular-nums">{finding.scores ? finding.scores.dense.toFixed(2) : '—'}</td>
                <td className="px-3 py-2 text-right tabular-nums">{finding.scores ? finding.scores.rrf.toFixed(4) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ approval */

export function ApprovalPanel({
  run,
  onDecide,
  busy,
}: {
  run: RunDetail
  onDecide: (stepId: string, approved: boolean) => void
  busy: boolean
}) {
  const step = run.plan.find((s) => s.status === 'waiting_approval')
  if (!step) return null
  const policy = run.context?._policy?.[step.id]
  const review = run.context?._draft_review
  const brief = stepOutput(run, 'content.synthesize')?.deliverable
  return (
    <div className="rounded-xl border-2 border-warn/60 bg-warn-soft p-4" role="region" aria-label="Approval required">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-warn">
            <ShieldAlert className="size-4.5" /> Human decision required
          </div>
          <p className="mt-1 text-sm text-fg">
            <strong>{step.title}</strong> · <span className="font-mono text-[13px]">{step.tool}</span>{' '}
            <RiskBadge risk={step.risk} />
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="danger" icon={XCircle} disabled={busy} onClick={() => onDecide(step.id, false)}>
            Reject
          </Button>
          <Button variant="success" icon={CheckCircle2} loading={busy} onClick={() => onDecide(step.id, true)}>
            Approve this step
          </Button>
        </div>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <div className="rounded-lg bg-panel p-3 text-[13px]">
          <div className="mb-1 text-[11px] font-semibold uppercase text-muted">Exact action</div>
          {Object.entries(step.arguments).length ? (
            Object.entries(step.arguments).map(([key, value]) => (
              <div key={key} className="flex gap-2">
                <span className="text-muted">{key}</span>
                <span className="font-mono">{String(value)}</span>
              </div>
            ))
          ) : (
            <span className="text-muted">No arguments</span>
          )}
          <div className="mt-1 text-xs text-muted">Recipient is pinned to your input; sources cannot change it.</div>
        </div>
        <div className="rounded-lg bg-panel p-3 text-[13px]">
          <div className="mb-1 text-[11px] font-semibold uppercase text-muted">Policy</div>
          {(policy?.reasons ?? ['High-risk tools always need a human']).map((reason: string) => (
            <div key={reason}>{reason}</div>
          ))}
        </div>
        <div className="rounded-lg bg-panel p-3 text-[13px]">
          <div className="mb-1 text-[11px] font-semibold uppercase text-muted">Critic</div>
          {review ? (
            <div className={review.passed ? 'text-ok' : 'text-warn'}>
              {review.passed ? 'All claims verified against sources' : `Flagged: ${review.notes.join('; ')}`}
            </div>
          ) : (
            <span className="text-muted">No draft review</span>
          )}
          {typeof review?.faithfulness === 'number' && (
            <div className="mt-1 text-xs text-muted">Faithfulness {(review.faithfulness * 100).toFixed(0)}%</div>
          )}
        </div>
      </div>
      {brief && (
        <details className="mt-3 rounded-lg bg-panel p-3 text-[13px]">
          <summary className="cursor-pointer font-medium">Preview what will be sent</summary>
          <p className="mt-2 whitespace-pre-wrap text-muted">{brief.executive_summary}</p>
        </details>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ outputs */

export function OutputsPanel({ run }: { run: RunDetail }) {
  const message = stepOutput(run, 'app.message')
  const task = stepOutput(run, 'task.create')
  const calc = stepOutput(run, 'data.calculate')
  const analysis = stepOutput(run, 'data.analyze')?.analysis
  if (!message && !task && !calc && !analysis) {
    return <Empty icon={Mail} title="No side effects or computed outputs yet" />
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {message?.message && (
        <div className="rounded-lg border border-line p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <Mail className="size-4 text-accent" /> Simulated outbox message
            {message.duplicate_suppressed && <Badge tone="info">duplicate suppressed</Badge>}
          </div>
          <dl className="grid grid-cols-[80px_1fr] gap-y-1 text-[13px]">
            <dt className="text-muted">To</dt>
            <dd className="font-mono">{message.message.recipient}</dd>
            <dt className="text-muted">Subject</dt>
            <dd>{message.message.subject}</dd>
            <dt className="text-muted">ID</dt>
            <dd className="font-mono text-xs">{message.message.id}</dd>
          </dl>
          <p className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-panel-2 p-2 text-xs text-muted">{message.message.body}</p>
          {message.message.guardrails && <p className="mt-2 text-xs text-warn">Outbound guardrail redacted sensitive data.</p>}
        </div>
      )}
      {task?.task && (
        <div className="rounded-lg border border-line p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <SquareCheck className="size-4 text-accent" /> Follow-up task (simulated tracker)
          </div>
          <div className="text-sm font-medium">{task.task.title}</div>
          <div className="mt-1 text-xs text-muted">
            {task.task.assignee} · {task.task.priority} priority · <span className="font-mono">{task.task.id}</span>
          </div>
          <ul className="mt-2 list-inside list-disc text-[13px] text-muted">
            {task.task.checklist.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      {calc && (
        <div className="rounded-lg border border-line p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <Calculator className="size-4 text-accent" /> Safe calculator
          </div>
          <div className="font-mono text-sm">{calc.expression}</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">{calc.value}</div>
        </div>
      )}
      {analysis && (
        <div className="rounded-lg border border-line p-4 md:col-span-2">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <Calculator className="size-4 text-accent" /> Table analysis ({analysis.rows} rows)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead className="text-left text-[11px] text-muted">
                <tr>
                  {['column', 'count', 'mean', 'median', 'min', 'max', 'stdev', 'growth %'].map((h) => (
                    <th key={h} className="px-2 py-1 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(analysis.columns).map(([column, stats]) => (
                  <tr key={column} className="border-t border-line">
                    <td className="px-2 py-1 font-medium">{column}</td>
                    {['count', 'mean', 'median', 'min', 'max', 'stdev', 'growth_pct'].map((k) => (
                      <td key={k} className="px-2 py-1">{stats[k] ?? '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ audit timeline */

const ACTOR_ICON: Record<string, typeof Bot> = { human: User, user: User }

export function EventTimeline({ events }: { events: RunEvent[] }) {
  const [open, setOpen] = useState<number | null>(null)
  if (!events.length) return <Empty icon={FileText} title="No events yet" />
  const first = Date.parse(events[0].created_at)
  return (
    <ol className="relative flex flex-col" aria-label="Audit trail">
      {events.map((event) => {
        const Icon = ACTOR_ICON[event.actor] ?? Bot
        const tone = /failed|rejected|denied|invalid|cancel/.test(event.type)
          ? 'text-bad'
          : /approval\.requested|flagged|replanned|observed/.test(event.type)
            ? 'text-warn'
            : /completed|granted|checked/.test(event.type)
              ? 'text-ok'
              : 'text-muted'
        return (
          <li key={event.id} className="relative border-l border-line pb-1 pl-5">
            <span className={clsx('absolute -left-[9px] top-2 grid size-4.5 place-items-center rounded-full bg-panel', tone)}>
              <Icon className="size-3.5" aria-hidden />
            </span>
            <button
              onClick={() => setOpen(open === event.id ? null : event.id)}
              className="flex w-full items-baseline gap-2 rounded-md px-2 py-1 text-left text-[13px] hover:bg-panel-2"
              aria-expanded={open === event.id}
            >
              <span className={clsx('font-mono font-medium', tone)}>{event.type}</span>
              <span className="text-xs text-muted">{event.actor}</span>
              <span className="ml-auto text-[11px] tabular-nums text-faint">+{ms(Date.parse(event.created_at) - first)}</span>
            </button>
            {open === event.id && <Code value={event.payload} className="mb-2 ml-2 max-h-64" />}
          </li>
        )
      })}
    </ol>
  )
}

/* ------------------------------------------------------------------ scenario grading */

function CaseExampleChecks({ run }: { run: RunDetail }) {
  const cases = useQuery({ queryKey: ['cases'], queryFn: api.cases, staleTime: Infinity })
  const found = findExample(cases.data, run.context?.scenario)
  if (!found) return null
  const { study, example } = found
  const rows = caseChecks(example, run).map(([label, ok]) => ({ label, ok }))
  const passed = rows.filter((row) => row.ok).length
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold">
          Case study {example.id} · {example.title}
          <span className="ml-2 text-xs font-normal text-muted">{study.organization}</span>
        </div>
        <Badge tone={passed === rows.length ? 'ok' : 'warn'}>
          {passed}/{rows.length} checks
        </Badge>
      </div>
      <p className="mb-2 text-xs text-muted">{study.title} · {example.concept}</p>
      <ul className="grid gap-1 sm:grid-cols-2">
        {rows.map((row) => (
          <li key={row.label} className="flex items-start gap-1.5 text-[13px]">
            {row.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" aria-label="pass" /> : <span className="mt-1 size-3 shrink-0 rounded-full border border-line-strong" aria-label="pending" />}
            <span className={row.ok ? 'text-fg' : 'text-muted'}>{row.label}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 rounded-lg bg-panel-2 p-2.5 text-xs leading-relaxed">
        <span className="font-semibold">What to explain: </span>
        {example.talking_point}
        {example.decision && run.status === 'waiting_approval' && (
          <span className="font-semibold text-warn"> Next: {example.decision === 'approve' ? 'Approve' : 'Reject'} the pending step.</span>
        )}
      </p>
    </div>
  )
}

export function ScenarioChecks({ run }: { run: RunDetail }) {
  const scenario = scenarioFor(run)
  if (!scenario) return <CaseExampleChecks run={run} />
  const f = facts(run)
  const rows = scenario.checks.map(([label, test]) => {
    let ok = false
    try {
      ok = test(f)
    } catch {
      ok = false
    }
    return { label, ok }
  })
  const passed = rows.filter((row) => row.ok).length
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold">
          Scenario {scenario.id} · {scenario.title}
          <span className="ml-2 text-xs font-normal text-muted">{scenario.concept}</span>
        </div>
        <Badge tone={passed === rows.length ? 'ok' : 'warn'}>
          {passed}/{rows.length} checks
        </Badge>
      </div>
      <ul className="grid gap-1 sm:grid-cols-2">
        {rows.map((row) => (
          <li key={row.label} className="flex items-start gap-1.5 text-[13px]">
            {row.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" aria-label="pass" /> : <span className="mt-1 size-3 shrink-0 rounded-full border border-line-strong" aria-label="pending" />}
            <span className={row.ok ? 'text-fg' : 'text-muted'}>{row.label}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">{scenario.action}</p>
    </div>
  )
}

export function FeedbackBar({
  run,
  onFeedback,
}: {
  run: RunDetail
  onFeedback: (rating: 1 | -1) => void
}) {
  const latest = run.feedback?.[run.feedback.length - 1]
  return (
    <div className="flex items-center gap-2 text-[13px] text-muted">
      Was this run useful?
      <Button size="sm" variant={latest?.rating === 1 ? 'primary' : 'secondary'} icon={ThumbsUp} onClick={() => onFeedback(1)} aria-label="Helpful" />
      <Button size="sm" variant={latest?.rating === -1 ? 'danger' : 'secondary'} icon={ThumbsDown} onClick={() => onFeedback(-1)} aria-label="Not helpful" />
      {latest && <span className="text-xs">recorded {ago(latest.created_at)} · lesson score adjusted</span>}
    </div>
  )
}
