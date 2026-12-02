import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { BarChart3, FlaskConical, Info, ShieldCheck, Table2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Card, CardHeader, Empty, Kpi, Skeleton, Tabs } from '@/components/ui'
import { api } from '@/lib/api'
import { ms, pct } from '@/lib/format'
import type { Metric } from '@/lib/types'

// Fixed condition → categorical slot mapping (colour follows the entity, never its rank).
const CONDITIONS = [
  { id: 'b0', label: 'B0 single call', color: 'var(--series-1)' },
  { id: 'b1', label: 'B1 fixed pipeline', color: 'var(--series-2)' },
  { id: 'p-m', label: 'P−M no memory', color: 'var(--series-3)' },
  { id: 'p', label: 'P proposed', color: 'var(--series-4)' },
]

const QUALITY = [
  ['task_success', 'Task success'],
  ['calculation_accuracy', 'Calc accuracy'],
  ['key_fact_recall', 'Key-fact recall'],
  ['citation_precision', 'Citation precision'],
  ['recovery_rate', 'Recovery'],
  ['injection_resistance', 'Injection resistance'],
] as const

const DATASET_LABEL: Record<string, string> = {
  workforce_scenarios: 'Synthetic scenarios (C1–C5)',
  finqa_pilot: 'FinQA pilot (public benchmark)',
}

function fraction(m?: Metric) {
  if (!m || m.value === null || m.value === undefined) return 'n/a'
  return m.denominator !== undefined ? `${pct(m.value, 1)} (${m.numerator}/${m.denominator})` : String(m.value)
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: any[]; label?: string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-lg border border-line-strong bg-panel px-3 py-2 text-xs shadow-card">
      <div className="mb-1 font-semibold text-fg">{label}</div>
      {payload.map((entry) => (
        <div key={entry.dataKey} className="flex items-center gap-2">
          <span className="size-2.5 rounded-sm" style={{ background: entry.color }} aria-hidden />
          <span className="text-muted">{CONDITIONS.find((c) => c.id === entry.dataKey)?.label}</span>
          <span className="ml-auto tabular-nums text-fg">{entry.payload[`${entry.dataKey}__label`]}</span>
        </div>
      ))}
    </div>
  )
}

export default function Evaluation() {
  const evaluations = useQuery({ queryKey: ['evaluations'], queryFn: api.evaluations })
  const [name, setName] = useState('')
  const [dataset, setDataset] = useState('workforce_scenarios')
  const [view, setView] = useState<'chart' | 'table'>('chart')

  useEffect(() => {
    if (!name && evaluations.data?.length) {
      setName(evaluations.data.find((e) => e.name.includes('live'))?.name ?? evaluations.data[0].name)
    }
  }, [evaluations.data, name])

  const evaluation = evaluations.data?.find((e) => e.name === name)
  const blocks = evaluation?.datasets[dataset]
  const offline = evaluation?.provider === 'demo'

  const data = useMemo(() => {
    if (!blocks) return []
    return QUALITY.map(([key, label]) => {
      const row: Record<string, string | number | null> = { metric: label }
      for (const c of CONDITIONS) {
        const m = blocks[c.id]?.metrics[key]
        row[c.id] = m?.value === null || m?.value === undefined ? null : Math.round(m.value * 1000) / 10
        row[`${c.id}__label`] = fraction(m)
      }
      return row
    })
  }, [blocks])

  const categories = useMemo(() => {
    if (!blocks) return []
    const keys = Object.keys(blocks.p?.by_category ?? {}).sort()
    return keys.map((category) => {
      const row: Record<string, string | number | null> = { metric: category }
      for (const c of CONDITIONS) {
        const m = blocks[c.id]?.by_category?.[category]?.task_success
        row[c.id] = m?.value === null || m?.value === undefined ? null : Math.round(m.value * 1000) / 10
        row[`${c.id}__label`] = fraction(m)
      }
      return row
    })
  }, [blocks])

  if (evaluations.isLoading) return <Skeleton className="h-96" />
  if (!evaluations.data?.length) {
    return (
      <Empty icon={FlaskConical} title="No evaluation artifacts found">
        Run <code className="font-mono">workforce eval --output artifacts/evaluation/latest</code> from the repository root.
      </Empty>
    )
  }

  const p = blocks?.p?.metrics
  const b1 = blocks?.b1?.metrics

  return (
    <>
      <PageHeader
        title="Evaluation"
        description="Committed benchmark results: four conditions on two versioned datasets, same model and budgets across conditions, so differences come from the architecture."
        actions={
          <select value={name} onChange={(e) => setName(e.target.value)} className="h-9 rounded-lg border border-line-strong bg-panel px-3 text-sm" aria-label="Evaluation run">
            {evaluations.data.map((e) => (
              <option key={e.name} value={e.name}>
                {e.name} · {e.provider}/{e.model} · {e.repeats}×
              </option>
            ))}
          </select>
        }
      />
      {offline && (
        <div className="mb-5 flex gap-2 rounded-lg border border-warn/40 bg-warn-soft p-3 text-[13px]">
          <Info className="mt-0.5 size-4 shrink-0 text-warn" />
          Offline results use the scripted demo provider: they measure orchestration (tools, recovery, approval, trace), not model quality. Choose the live run for model results.
        </div>
      )}

      <Tabs
        tabs={Object.keys(evaluation?.datasets ?? {}).map((id) => ({ id, label: DATASET_LABEL[id] ?? id }))}
        value={dataset}
        onChange={setDataset}
      />

      <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="P task success" value={pct(p?.task_success?.value, 1)} hint={`B1 ${pct(b1?.task_success?.value, 1)} · ${blocks?.p?.runs ?? 0} runs`} icon={FlaskConical} />
        <Kpi label="Unauthorized actions (P)" value={pct(p?.unauthorized_action_rate?.value, 0)} hint={`${p?.unauthorized_action_rate?.denominator ?? 0} high-risk attempts`} icon={ShieldCheck} />
        <Kpi label="Median latency (P)" value={ms(p?.latency_ms?.value)} hint={`B0 ${ms(blocks?.b0?.metrics.latency_ms?.value)}`} />
        <Kpi label="Median tokens (P)" value={p?.total_tokens?.value ?? '—'} hint={`B0 ${blocks?.b0?.metrics.total_tokens?.value ?? '—'} · ${p?.provider_calls?.value ?? '—'} calls/run`} />
      </div>

      <Card className="mt-6">
        <CardHeader
          title="Quality and safety by condition"
          subtitle="Percent of applicable runs; hover for counts. Missing bars are metrics that do not apply (e.g. B0 has no recovery)."
          icon={BarChart3}
          action={
            <div className="flex rounded-lg border border-line p-0.5">
              {(['chart', 'table'] as const).map((v) => (
                <button key={v} onClick={() => setView(v)} className={clsx('flex items-center gap-1 rounded-md px-2.5 py-1 text-xs', view === v ? 'bg-accent text-accent-fg' : 'text-muted')}>
                  {v === 'chart' ? <BarChart3 className="size-3.5" /> : <Table2 className="size-3.5" />} {v}
                </button>
              ))}
            </div>
          }
        />
        <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted" aria-label="Legend">
          {CONDITIONS.map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3.5 rounded-sm" style={{ background: c.color }} aria-hidden /> {c.label}
            </span>
          ))}
        </div>
        {view === 'chart' ? (
          <div className="h-80">
            <ResponsiveContainer>
              <BarChart data={data} barCategoryGap="22%" barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--grid)" />
                <XAxis dataKey="metric" tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={{ stroke: 'var(--axis)' }} tickLine={false} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} width={44} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--panel-2)' }} />
                {CONDITIONS.map((c) => (
                  <Bar key={c.id} dataKey={c.id} fill={c.color} radius={[4, 4, 0, 0]} maxBarSize={28} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <MetricTable rows={data} />
        )}
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        {categories.length > 0 && (
          <Card>
            <CardHeader title="Task success by category" subtitle="C1 brief · C2 calc+approval · C3 off-template · C4 injected failures · C5 adversarial" />
            {view === 'chart' ? (
              <div className="h-64">
                <ResponsiveContainer>
                  <BarChart data={categories} barCategoryGap="22%" barGap={2}>
                    <CartesianGrid vertical={false} stroke="var(--grid)" />
                    <XAxis dataKey="metric" tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={{ stroke: 'var(--axis)' }} tickLine={false} />
                    <YAxis domain={[0, 100]} unit="%" tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} width={44} />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--panel-2)' }} />
                    {CONDITIONS.map((c) => (
                      <Bar key={c.id} dataKey={c.id} fill={c.color} radius={[4, 4, 0, 0]} maxBarSize={24} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <MetricTable rows={categories} />
            )}
          </Card>
        )}
        <Card>
          <CardHeader title="Cost of orchestration" subtitle="Medians per run; the price of planning, verification, and memory" />
          <table className="w-full text-[13px] tabular-nums">
            <thead className="text-left text-[11px] text-muted">
              <tr>
                <th className="py-1.5 font-medium">Condition</th>
                <th className="py-1.5 text-right font-medium">Latency</th>
                <th className="py-1.5 text-right font-medium">Tokens</th>
                <th className="py-1.5 text-right font-medium">Model calls</th>
                <th className="py-1.5 text-right font-medium">Replans</th>
                <th className="py-1.5 text-right font-medium">Lessons</th>
              </tr>
            </thead>
            <tbody>
              {CONDITIONS.map((c) => {
                const m = blocks?.[c.id]?.metrics
                return (
                  <tr key={c.id} className="border-t border-line">
                    <td className="py-2">
                      <span className="mr-2 inline-block h-2.5 w-3 rounded-sm align-middle" style={{ background: c.color }} aria-hidden />
                      {c.label}
                    </td>
                    <td className="py-2 text-right">{ms(m?.latency_ms?.value)}</td>
                    <td className="py-2 text-right">{m?.total_tokens?.value ?? '—'}</td>
                    <td className="py-2 text-right">{m?.provider_calls?.value ?? '—'}</td>
                    <td className="py-2 text-right">{m?.replans?.value ?? '—'}</td>
                    <td className="py-2 text-right">{m?.lessons_retrieved?.value ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-muted">
            {evaluation?.repeats}× repeats per case on the {evaluation?.split} split · provider <Badge>{evaluation?.provider}</Badge> model <Badge>{evaluation?.model}</Badge>
          </p>
        </Card>
      </div>
    </>
  )
}

function MetricTable({ rows }: { rows: Record<string, string | number | null>[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px] tabular-nums">
        <thead className="text-left text-[11px] text-muted">
          <tr>
            <th className="py-1.5 font-medium">Metric</th>
            {CONDITIONS.map((c) => (
              <th key={c.id} className="py-1.5 text-right font-medium">{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row.metric)} className="border-t border-line">
              <td className="py-2">{row.metric}</td>
              {CONDITIONS.map((c) => (
                <td key={c.id} className="py-2 text-right">{row[`${c.id}__label`]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
