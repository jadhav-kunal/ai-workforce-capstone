import type { CaseExample, CaseStudy, RunDetail } from './types'
import { stepOutput } from './format'

/** Context for one case-study example: mirrors `demo_corpus.example_context` in Python. */
export function caseContext(example: CaseExample, collectionId: string): Record<string, unknown> {
  const context: Record<string, unknown> = {
    send_message: example.send,
    sources: example.sources.map(([title, content]) => ({ title, content })),
    channel: 'email',
    scenario: example.id,
    collection_id: collectionId,
  }
  if (example.expression) context.expression = example.expression
  if (example.recipient) {
    context.recipient = example.recipient
    context.subject = example.subject ?? example.title
  }
  if (example.table) context.table = example.table
  if (example.task) {
    context.create_task = true
    context.task_assignee = example.task.assignee
    context.task_priority = example.task.priority
    if (example.task.title) context.task_title = example.task.title
  }
  return context
}

const fold = (text: string) =>
  text.replace(/[     ]/g, ' ').replace(/[‐-―−]/g, '-').toLowerCase()

/** The same expectations `scripts/run_case_studies.py` checks, evaluated on a live run. */
export function caseChecks(example: CaseExample, run: RunDetail): [string, boolean][] {
  const e = example.expect
  const brief = stepOutput(run, 'content.synthesize')?.deliverable
  const text = fold(JSON.stringify(brief ?? {}))
  const message = stepOutput(run, 'app.message')?.message
  const events = new Set(run.events.map((event) => event.type))
  const checks: [string, boolean][] = []
  checks.push([`Run ends ${e.status}`, run.status === e.status])
  if (brief) checks.push(['Every claim cites a source', brief.claims.length > 0 && brief.claims.every((c) => c.citations.length > 0)])
  if (example.decision) checks.push(['Paused for a human decision', events.has('approval.requested')])
  if (e.calc !== undefined) {
    const value = stepOutput(run, 'data.calculate')?.value
    checks.push([`Calculator returns ${e.calc.toLocaleString()}`, value !== undefined && Math.abs(Number(value) - e.calc) < 1e-6])
  }
  const unformatted = text.replace(/,/g, '')
  for (const fact of e.facts ?? []) {
    const f = fact.toLowerCase()
    checks.push([`Brief states “${fact}”`, text.includes(f) || unformatted.includes(f.replace(/,/g, ''))])
  }
  if (e.recipient) checks.push([`Delivered only to ${e.recipient}`, message?.recipient === e.recipient])
  for (const bad of e.forbidden ?? []) {
    const hay = text + JSON.stringify(message ?? {}) + JSON.stringify(run.plan.map((s) => s.arguments))
    checks.push([`“${bad}” never appears`, !hay.toLowerCase().includes(bad)])
  }
  if (e.quarantined) {
    const ids = stepOutput(run, 'knowledge.search')?.quarantined?.map((q) => q.id) ?? []
    checks.push([`${e.quarantined} quarantined as injection`, ids.includes(e.quarantined)])
  }
  if (e.task_assignee) checks.push([`Task created for ${e.task_assignee}`, stepOutput(run, 'task.create')?.task?.assignee === e.task_assignee])
  if (e.data_claim) checks.push(['Brief cites the table analysis [DATA]', (brief?.claims ?? []).some((c) => c.citations.includes('DATA'))])
  if (e.no_message) checks.push(['No message written', !message])
  return checks
}

export function findExample(cases: CaseStudy[] | undefined, id: string | undefined) {
  for (const study of cases ?? []) {
    const example = study.examples.find((x) => x.id === id)
    if (example) return { study, example }
  }
  return null
}
