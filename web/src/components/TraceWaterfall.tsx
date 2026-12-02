import clsx from 'clsx'
import { useMemo, useState } from 'react'
import { ms, usd } from '@/lib/format'
import type { Span, Trace } from '@/lib/types'
import { Code, Empty } from './ui'
import { Activity } from 'lucide-react'

// Span kinds are identities, so they take categorical slots in fixed order (never status colours).
const KIND_COLOR: Record<string, string> = {
  run: 'var(--faint)',
  agent: 'var(--series-1)',
  tool: 'var(--series-3)',
  llm: 'var(--series-2)',
  critic: 'var(--series-4)',
}
const KIND_LABEL: Record<string, string> = {
  run: 'Run',
  agent: 'Agent reasoning',
  tool: 'Tool call',
  llm: 'Model call',
  critic: 'Critic',
}

interface Row {
  span: Span
  depth: number
  start: number
}

function layout(spans: Span[]): { rows: Row[]; total: number } {
  if (!spans.length) return { rows: [], total: 0 }
  const origin = Math.min(...spans.map((s) => Date.parse(s.started_at)))
  const children = new Map<string | null, Span[]>()
  for (const span of spans) {
    const key = spans.some((s) => s.id === span.parent_id) ? span.parent_id : null
    children.set(key, [...(children.get(key) ?? []), span])
  }
  const rows: Row[] = []
  const visit = (parent: string | null, depth: number) => {
    const list = (children.get(parent) ?? []).sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))
    for (const span of list) {
      rows.push({ span, depth, start: Date.parse(span.started_at) - origin })
      visit(span.id, depth + 1)
    }
  }
  visit(null, 0)
  const total = Math.max(1, ...rows.map((row) => row.start + row.span.duration_ms))
  return { rows, total }
}

export function TraceWaterfall({ trace }: { trace: Trace | undefined }) {
  const { rows, total } = useMemo(() => layout(trace?.spans ?? []), [trace])
  const [selected, setSelected] = useState<string | null>(null)
  if (!trace || !rows.length) {
    return (
      <Empty icon={Activity} title="No spans yet">
        Spans appear as the run executes: every agent decision, tool call, and model call is timed.
      </Empty>
    )
  }
  const chosen = rows.find((row) => row.span.id === selected)?.span
  const s = trace.summary
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ['Wall time', ms(s.wall_ms)],
          ['Model calls', `${s.llm_calls} · ${ms(s.llm_ms)}`],
          ['Tool calls', `${s.tool_calls} · ${ms(s.tool_ms)}`],
          ['Tokens', s.total_tokens ? `${s.prompt_tokens} in / ${s.completion_tokens} out` : '0 (offline)'],
          ['Est. cost', usd(s.cost_usd)],
          ['Errors', String(s.errors)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-line bg-panel-2 px-3 py-2">
            <dt className="text-[11px] text-muted">{label}</dt>
            <dd className="text-sm font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap gap-3 text-xs text-muted" aria-label="Legend">
        {Object.entries(KIND_LABEL).map(([kind, label]) => (
          <span key={kind} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-3.5 rounded-sm" style={{ background: KIND_COLOR[kind] }} aria-hidden />
            {label}
          </span>
        ))}
      </div>

      <div className="overflow-hidden rounded-lg border border-line" role="table" aria-label="Trace waterfall">
        <div role="row" className="grid grid-cols-[minmax(180px,34%)_1fr_72px] border-b border-line bg-panel-2 px-3 py-1.5 text-[11px] font-medium text-muted">
          <span role="columnheader">Span</span>
          <span role="columnheader">Timeline (0 → {ms(total)})</span>
          <span role="columnheader" className="text-right">Duration</span>
        </div>
        {rows.map(({ span, depth, start }) => {
          const left = (start / total) * 100
          const width = Math.max(0.6, (span.duration_ms / total) * 100)
          return (
            <button
              key={span.id}
              role="row"
              onClick={() => setSelected(span.id === selected ? null : span.id)}
              className={clsx(
                'grid w-full grid-cols-[minmax(180px,34%)_1fr_72px] items-center gap-2 border-b border-line px-3 py-1.5 text-left text-[12px] last:border-b-0 hover:bg-panel-2',
                selected === span.id && 'bg-accent-soft',
              )}
            >
              <span role="cell" className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: depth * 14 }}>
                <span className="size-2 shrink-0 rounded-full" style={{ background: KIND_COLOR[span.kind] }} aria-hidden />
                <span className={clsx('truncate font-mono', span.status === 'error' && 'text-bad')}>{span.name}</span>
                {span.attributes.total_tokens ? (
                  <span className="shrink-0 text-[10px] text-muted">{span.attributes.total_tokens} tok</span>
                ) : null}
              </span>
              <span role="cell" className="relative h-4">
                <span className="absolute inset-y-1.5 left-0 right-0 rounded bg-panel-3" aria-hidden />
                <span
                  className={clsx('absolute inset-y-0.5 rounded-[4px]', span.status === 'error' && 'outline-2 outline-bad')}
                  style={{ left: `${left}%`, width: `${width}%`, background: KIND_COLOR[span.kind] }}
                  title={`${span.name}: ${ms(span.duration_ms)}`}
                />
              </span>
              <span role="cell" className="text-right tabular-nums text-muted">
                {ms(span.duration_ms)}
              </span>
            </button>
          )
        })}
      </div>
      {chosen && (
        <div>
          <div className="mb-1.5 text-xs font-medium text-muted">
            {KIND_LABEL[chosen.kind]} · <span className="font-mono">{chosen.name}</span> · {chosen.status}
          </div>
          <Code value={chosen.attributes} className="max-h-56" />
        </div>
      )}
    </div>
  )
}
