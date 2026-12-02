import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Ban, Copy, GitBranch, Radio, RotateCcw, Workflow } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { AgentGraph } from '@/components/AgentGraph'
import {
  ApprovalPanel,
  BriefView,
  EventTimeline,
  EvidencePanel,
  FeedbackBar,
  OutputsPanel,
  ScenarioChecks,
} from '@/components/RunPanels'
import { TraceWaterfall } from '@/components/TraceWaterfall'
import { Badge, Button, Card, CardHeader, Code, RiskBadge, Skeleton, StatusBadge, Tabs } from '@/components/ui'
import { api } from '@/lib/api'
import { ago, TERMINAL } from '@/lib/format'
import { useRunStream } from '@/lib/stream'
import type { PolicyDecision, RunDetail as Detail } from '@/lib/types'

type Tab = 'brief' | 'evidence' | 'plan' | 'outputs' | 'trace' | 'audit' | 'raw'

function PlanTable({ run }: { run: Detail }) {
  const policies: Record<string, PolicyDecision> = run.context?._policy ?? {}
  return (
    <ol className="flex flex-col gap-2">
      {run.plan.map((step, index) => (
        <li key={step.id} className="rounded-lg border border-line p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="grid size-6 place-items-center rounded-full bg-panel-3 text-xs font-semibold tabular-nums">{index + 1}</span>
            <span className="text-sm font-medium">{step.title}</span>
            <Badge tone="accent">{step.agent}</Badge>
            <span className="font-mono text-xs text-muted">{step.tool}</span>
            <RiskBadge risk={step.risk} />
            <span className="ml-auto">
              <StatusBadge status={step.status} />
            </span>
          </div>
          <p className="mt-1.5 text-[13px] text-muted">{step.instruction}</p>
          {Object.keys(step.arguments).length > 0 && (
            <div className="mt-1.5 font-mono text-xs text-muted">{JSON.stringify(step.arguments)}</div>
          )}
          {policies[step.id] && (
            <div className="mt-1.5 text-xs">
              <span className={clsx('font-medium', policies[step.id].action === 'deny' ? 'text-bad' : policies[step.id].action === 'require_approval' ? 'text-warn' : 'text-ok')}>
                policy: {policies[step.id].action.replace('_', ' ')}
              </span>{' '}
              <span className="text-muted">— {policies[step.id].reasons.join('; ')}</span>
            </div>
          )}
          {step.output?.error && <div className="mt-1.5 rounded bg-bad-soft px-2 py-1 text-xs text-bad">{step.output.error}</div>}
        </li>
      ))}
    </ol>
  )
}

export default function RunDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const client = useQueryClient()
  const [tab, setTab] = useState<Tab>('brief')
  const stream = useRunStream(id)
  const runQuery = useQuery({
    queryKey: ['run', id],
    queryFn: ({ signal }) => api.run(id, signal),
    // SSE drives updates; polling is the safety net and keeps running when the tab is unfocused.
    refetchInterval: (query) => (query.state.data && TERMINAL.includes(query.state.data.status) ? false : 3000),
    refetchIntervalInBackground: true,
  })
  const trace = useQuery({ queryKey: ['trace', id], queryFn: () => api.trace(id), enabled: tab === 'trace' })
  const refresh = () => {
    client.invalidateQueries({ queryKey: ['run', id] })
    client.invalidateQueries({ queryKey: ['approvals'] })
    client.invalidateQueries({ queryKey: ['runs'] })
  }

  const decide = useMutation({
    mutationFn: ({ stepId, approved }: { stepId: string; approved: boolean }) => api.approve(id, stepId, approved),
    onSuccess: (run) => {
      toast.success(run.status === 'rejected' ? 'Rejected — nothing was sent' : 'Approved — the operator ran exactly that step')
      refresh()
    },
    onError: (error: Error) => toast.error('Decision not recorded', { description: error.message }),
  })
  const cancel = useMutation({
    mutationFn: () => api.cancel(id),
    onSuccess: () => {
      toast('Run cancelled')
      refresh()
    },
    onError: (error: Error) => toast.error(error.message),
  })
  const replay = useMutation({
    mutationFn: () => api.replay(id),
    onSuccess: (run) => {
      toast.success('Replaying with the same inputs')
      navigate(`/runs/${run.id}`)
    },
  })
  const feedback = useMutation({
    mutationFn: (rating: 1 | -1) => api.feedback(id, rating),
    onSuccess: (result) => {
      toast.success(`Feedback saved · ${result.lessons_adjusted} lesson score(s) adjusted`)
      refresh()
    },
  })

  const run = runQuery.data
  if (runQuery.isLoading) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-40" />
        <Skeleton className="h-80" />
      </div>
    )
  }
  if (!run) {
    return (
      <Card>
        <p className="text-sm">Run not found. <Link to="/runs" className="text-accent underline">Back to history</Link></p>
      </Card>
    )
  }

  const terminal = TERMINAL.includes(run.status)
  const execution = run.result?.execution
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'brief', label: 'Brief & verdicts' },
    { id: 'evidence', label: 'Evidence', count: run.plan.find((s) => s.tool === 'knowledge.search')?.output?.findings?.length },
    { id: 'plan', label: 'Plan', count: run.plan.length },
    { id: 'outputs', label: 'Outputs' },
    { id: 'trace', label: 'Trace' },
    { id: 'audit', label: 'Audit log', count: run.events.length },
    { id: 'raw', label: 'Raw' },
  ]

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-4xl">
          <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
            <Link to="/runs" className="hover:text-fg">Runs</Link> /
            <button
              className="inline-flex items-center gap-1 font-mono hover:text-fg"
              onClick={() => {
                navigator.clipboard?.writeText(run.id)
                toast('Run ID copied')
              }}
            >
              {run.id} <Copy className="size-3" />
            </button>
            <span>· {ago(run.created_at)}</span>
            {run.context?.replay_of && (
              <Link to={`/runs/${run.context.replay_of}`} className="inline-flex items-center gap-1 hover:text-fg">
                <GitBranch className="size-3" /> replay of {run.context.replay_of}
              </Link>
            )}
          </div>
          <h1 className="text-xl font-semibold leading-snug tracking-tight">{run.objective}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={run.status} />
            {stream.connected && !TERMINAL.includes(run.status) && (
              <Badge tone="info">
                <Radio className="size-3 animate-pulse" /> live
              </Badge>
            )}
            {execution && (
              <>
                <Badge>planner: {String(execution.planner)}</Badge>
                <Badge tone={execution.replans ? 'warn' : 'neutral'}>{execution.replans} replans</Badge>
                <Badge>{execution.draft_revisions} revisions</Badge>
                <Badge>{execution.step_attempts} step attempts</Badge>
              </>
            )}
            {run.result?.review && <Badge tone="accent">quality {Math.round(run.result.review.quality_score * 100)}%</Badge>}
          </div>
        </div>
        <div className="flex gap-2">
          {!terminal && (
            <Button variant="danger" icon={Ban} loading={cancel.isPending} onClick={() => cancel.mutate()}>
              Cancel
            </Button>
          )}
          <Button icon={RotateCcw} loading={replay.isPending} onClick={() => replay.mutate()}>
            Replay
          </Button>
        </div>
      </div>

      {run.error && <div className="mb-4 rounded-lg border border-bad/30 bg-bad-soft p-3 text-sm text-bad">{run.error}</div>}

      <div className="flex flex-col gap-5">
        {run.status === 'waiting_approval' && (
          <ApprovalPanel run={run} busy={decide.isPending} onDecide={(stepId, approved) => decide.mutate({ stepId, approved })} />
        )}

        <Card>
          <CardHeader title="Agent pipeline" subtitle="Live state of each role; the dashed arc is the bounded replan loop" icon={Workflow} />
          <AgentGraph run={run} />
        </Card>

        <ScenarioChecks run={run} />

        <Card>
          <Tabs tabs={tabs} value={tab} onChange={setTab} />
          <div className="pt-5">
            {tab === 'brief' && <BriefView run={run} />}
            {tab === 'evidence' && <EvidencePanel run={run} />}
            {tab === 'plan' && <PlanTable run={run} />}
            {tab === 'outputs' && <OutputsPanel run={run} />}
            {tab === 'trace' && <TraceWaterfall trace={trace.data} />}
            {tab === 'audit' && <EventTimeline events={run.events} />}
            {tab === 'raw' && <Code value={run} className="max-h-[560px]" />}
          </div>
        </Card>

        {run.result?.review && (
          <Card>
            <CardHeader title="Critic reflection & lesson" subtitle="Stored in episodic memory and recalled for similar objectives" />
            <p className="text-sm">{run.result.review.reflection}</p>
            <p className="mt-2 rounded-lg bg-panel-2 p-3 text-[13px] text-muted">{run.result.review.lesson_saved}</p>
            <div className="mt-4">
              <FeedbackBar run={run} onFeedback={(rating) => feedback.mutate(rating)} />
            </div>
          </Card>
        )}
      </div>
    </>
  )
}
