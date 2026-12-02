import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  Brain,
  CheckCircle2,
  Coins,
  Inbox,
  ListChecks,
  Rocket,
  ShieldCheck,
  Timer,
  Wrench,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardHeader, Empty, Kpi, Skeleton, StatusBadge } from '@/components/ui'
import { api } from '@/lib/api'
import { ago, compact, ms, pct, usd } from '@/lib/format'
import { SCENARIOS } from '@/lib/scenarios'

const STATUS_ORDER = ['completed', 'waiting_approval', 'running', 'queued', 'failed', 'rejected', 'cancelled']
const STATUS_FILL: Record<string, string> = {
  completed: 'var(--ok)',
  waiting_approval: 'var(--warn)',
  running: 'var(--info)',
  queued: 'var(--faint)',
  failed: 'var(--bad)',
  rejected: 'var(--bad)',
  cancelled: 'var(--faint)',
}

export default function Dashboard() {
  const navigate = useNavigate()
  const telemetry = useQuery({ queryKey: ['telemetry'], queryFn: api.telemetry, refetchInterval: 10000 })
  const runs = useQuery({ queryKey: ['runs', 'recent'], queryFn: () => api.runs({ limit: 8 }), refetchInterval: 10000 })
  const events = useQuery({ queryKey: ['events'], queryFn: () => api.recentEvents(30), refetchInterval: 10000 })
  const approvals = useQuery({ queryKey: ['approvals'], queryFn: ({ signal }) => api.approvals(signal) })

  const t = telemetry.data
  const total = t ? Object.values(t.runs_by_status).reduce((a, b) => a + b, 0) : 0
  const completed = t?.runs_by_status.completed ?? 0
  const decided = total - (t?.runs_by_status.waiting_approval ?? 0) - (t?.runs_by_status.running ?? 0) - (t?.runs_by_status.queued ?? 0)
  const toolData = Object.values(
    (t?.tool_calls ?? []).reduce<Record<string, { tool: string; ok: number; error: number }>>((acc, row) => {
      acc[row.tool] ??= { tool: row.tool, ok: 0, error: 0 }
      acc[row.tool][row.status === 'ok' ? 'ok' : 'error'] += row.count
      return acc
    }, {}),
  ).sort((a, b) => b.ok + b.error - (a.ok + a.error))

  return (
    <>
      <PageHeader
        title="Mission control"
        description="Every run is planned by the model, checked by code, verified by the critic, and approved by a person before anything leaves the building."
        actions={
          <Button variant="primary" icon={Rocket} onClick={() => navigate('/new')}>
            Launch a run
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        {telemetry.isLoading ? (
          Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28" />)
        ) : (
          <>
            <Kpi label="Runs" value={compact(total)} icon={Activity} hint={`${completed} completed`} />
            <Kpi label="Success rate" value={pct(decided ? completed / decided : null)} icon={CheckCircle2} hint="of finished runs" />
            <Kpi label="Awaiting you" value={approvals.data?.length ?? 0} icon={Inbox} hint="exact-step approvals" />
            <Kpi label="Lessons learned" value={compact(t?.lessons)} icon={Brain} hint={`${t?.feedback.up ?? 0} 👍 · ${t?.feedback.down ?? 0} 👎`} />
            <Kpi label="Model tokens" value={compact(t?.llm_tokens)} icon={Coins} hint={`${t?.llm_calls ?? 0} calls · ${usd(t?.llm_cost_usd)}`} />
            <Kpi label="Run latency p50" value={ms(t?.run_latency_p50_ms)} icon={Timer} hint={`p95 ${ms(t?.run_latency_p95_ms)}`} />
          </>
        )}
      </div>

      {total > 0 && t && (
        <div className="mt-4" aria-label="Runs by status">
          <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full">
            {STATUS_ORDER.filter((s) => t.runs_by_status[s]).map((s) => (
              <div key={s} style={{ flex: t.runs_by_status[s], background: STATUS_FILL[s] }} title={`${s}: ${t.runs_by_status[s]}`} />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-3">
            {STATUS_ORDER.filter((s) => t.runs_by_status[s]).map((s) => (
              <span key={s} className="flex items-center gap-1.5 text-xs text-muted">
                <StatusBadge status={s} /> <span className="tabular-nums">{t.runs_by_status[s]}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Recent runs" icon={ListChecks} action={<Link to="/runs" className="text-[13px] text-accent hover:underline">View all</Link>} />
          {runs.isLoading ? (
            <Skeleton className="h-48" />
          ) : !runs.data?.length ? (
            <Empty icon={Rocket} title="No runs yet">
              Start with scenario <Link className="text-accent underline" to="/new?scenario=L3">L3 · Human approval gate</Link> to see the full loop.
            </Empty>
          ) : (
            <ul className="divide-y divide-line">
              {runs.data.map((run) => (
                <li key={run.id}>
                  <Link to={`/runs/${run.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-panel-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{run.objective}</div>
                      <div className="mt-0.5 flex gap-2 text-xs text-muted">
                        <span className="font-mono">{run.id}</span>
                        <span>· {run.plan.length} steps</span>
                        <span>· {ago(run.created_at)}</span>
                        {run.context?.scenario && <Badge tone="accent">{run.context.scenario}</Badge>}
                      </div>
                    </div>
                    <StatusBadge status={run.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Live activity" subtitle="Audit events streamed over SSE as agents act" icon={Activity} />
          <ol className="scroll-thin flex max-h-[420px] flex-col gap-0.5 overflow-y-auto">
            {[...(events.data ?? [])].reverse().map((event) => (
              <li key={event.id}>
                <Link to={`/runs/${event.run_id}`} className="flex items-baseline gap-2 rounded-md px-2 py-1 text-[13px] hover:bg-panel-2">
                  <span className="font-mono text-[12px] text-fg">{event.type}</span>
                  <span className="text-xs text-muted">{event.actor}</span>
                  <span className="ml-auto shrink-0 text-[11px] text-faint">{ago(event.created_at)}</span>
                </Link>
              </li>
            ))}
            {!events.data?.length && <li className="px-2 py-6 text-center text-sm text-muted">Waiting for the first event…</li>}
          </ol>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card>
          <CardHeader title="Tool calls" subtitle="Traced executions per registered tool" icon={Wrench} />
          {toolData.length ? (
            <>
            <div className="mb-2 flex gap-4 text-xs text-muted" aria-label="Legend">
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3.5 rounded-sm bg-[var(--series-1)]" aria-hidden /> succeeded</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3.5 rounded-sm bg-bad" aria-hidden /> errored</span>
            </div>
            <div className="h-56">
              <ResponsiveContainer>
                <BarChart data={toolData} layout="vertical" margin={{ left: 8, right: 16 }} barCategoryGap={8}>
                  <CartesianGrid horizontal={false} stroke="var(--grid)" />
                  <XAxis type="number" allowDecimals={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={{ stroke: 'var(--axis)' }} tickLine={false} />
                  <YAxis type="category" dataKey="tool" width={130} tick={{ fill: 'var(--muted)', fontSize: 11, fontFamily: 'var(--font-mono)' }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: 'var(--panel-2)' }} contentStyle={{ background: 'var(--panel)', border: '1px solid var(--line-strong)', borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="ok" name="succeeded" stackId="a" fill="var(--series-1)" radius={[0, 4, 4, 0]} />
                  <Bar dataKey="error" name="errored" stackId="a" fill="var(--bad)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            </>
          ) : (
            <Empty icon={Wrench} title="No tool calls traced yet" />
          )}
        </Card>

        <Card>
          <CardHeader
            title="Try a scenario"
            subtitle="Twelve capability scenarios plus three real-world case studies"
            icon={ShieldCheck}
            action={
              <span className="flex gap-3">
                <Link to="/cases" className="text-[13px] font-medium text-accent hover:underline">Case studies</Link>
                <Link to="/new" className="text-[13px] text-accent hover:underline">Library</Link>
              </span>
            }
          />
          <div className="grid gap-2 sm:grid-cols-2">
            {SCENARIOS.filter((s) => ['L3', 'L6', 'L9', 'L11', 'L12', 'L10'].includes(s.id)).map((s) => (
              <Link key={s.id} to={`/new?scenario=${s.id}`} className="rounded-lg border border-line p-3 hover:border-accent/50 hover:bg-panel-2">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <span className="font-mono text-xs text-muted">{s.id}</span> {s.title}
                </div>
                <div className="mt-1 text-xs text-muted">{s.concept}</div>
              </Link>
            ))}
          </div>
        </Card>
      </div>
    </>
  )
}
