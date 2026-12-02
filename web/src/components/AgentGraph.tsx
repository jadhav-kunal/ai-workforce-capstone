import clsx from 'clsx'
import type { RunDetail } from '@/lib/types'

type NodeState = 'idle' | 'active' | 'done' | 'warn' | 'error' | 'skipped'

interface GraphNode {
  id: string
  label: string
  sub: string
  state: NodeState
}

const STATE_STYLE: Record<NodeState, { ring: string; fill: string; text: string; label: string }> = {
  idle: { ring: 'var(--line-strong)', fill: 'var(--panel)', text: 'var(--muted)', label: 'waiting' },
  active: { ring: 'var(--info)', fill: 'var(--info-soft)', text: 'var(--fg)', label: 'working' },
  done: { ring: 'var(--ok)', fill: 'var(--ok-soft)', text: 'var(--fg)', label: 'done' },
  warn: { ring: 'var(--warn)', fill: 'var(--warn-soft)', text: 'var(--fg)', label: 'needs you' },
  error: { ring: 'var(--bad)', fill: 'var(--bad-soft)', text: 'var(--fg)', label: 'failed' },
  skipped: { ring: 'var(--line)', fill: 'transparent', text: 'var(--faint)', label: 'not planned' },
}

function stepState(run: RunDetail, tools: string[]): NodeState {
  const steps = run.plan.filter((step) => tools.includes(step.tool))
  if (!steps.length) return run.plan.length ? 'skipped' : 'idle'
  if (steps.some((step) => step.status === 'running')) return 'active'
  if (steps.some((step) => step.status === 'waiting_approval')) return 'warn'
  if (steps.every((step) => step.status === 'completed')) return 'done'
  if (steps.some((step) => step.status === 'failed' || step.status === 'rejected')) {
    return steps.some((step) => step.status === 'completed') ? 'warn' : 'error'
  }
  return 'idle'
}

export function buildNodes(run: RunDetail): GraphNode[] {
  const events = new Set(run.events.map((event) => event.type))
  const planned = events.has('plan.created')
  const status = run.status
  const highRisk = run.plan.filter((step) => step.risk !== 'low')
  const lessons = run.context?.delegation?.prior_lessons?.length ?? 0

  const approval: NodeState = events.has('policy.denied') || events.has('approval.rejected')
    ? 'error'
    : status === 'waiting_approval'
      ? 'warn'
      : events.has('approval.granted') || events.has('approval.auto_granted')
        ? 'done'
        : !highRisk.length && planned
          ? 'skipped'
          : 'idle'

  const critic: NodeState = events.has('critic.flagged')
    ? 'warn'
    : events.has('critic.checked')
      ? 'done'
      : run.plan.some((step) => step.tool === 'content.synthesize' && step.status === 'running')
        ? 'active'
        : 'idle'

  return [
    { id: 'intake', label: 'Intake', sub: 'objective + sources', state: 'done' },
    {
      id: 'manager',
      label: 'Manager',
      sub: `${lessons} lesson${lessons === 1 ? '' : 's'} · budget`,
      state: planned ? 'done' : status === 'running' ? 'active' : 'idle',
    },
    {
      id: 'planner',
      label: 'Planner',
      sub: `${run.plan.length || '–'} typed steps`,
      state: events.has('plan.fallback') ? 'warn' : planned ? 'done' : status === 'running' ? 'active' : 'idle',
    },
    {
      id: 'validator',
      label: 'Validator',
      sub: events.has('plan.repaired') ? 'repaired once' : 'schema · risk · recipient',
      state: events.has('plan.invalid') && !planned ? 'error' : planned ? 'done' : 'idle',
    },
    { id: 'researcher', label: 'Researcher', sub: 'hybrid RAG', state: stepState(run, ['knowledge.search']) },
    { id: 'analyst', label: 'Analyst', sub: 'calc · analytics', state: stepState(run, ['data.calculate', 'data.analyze']) },
    { id: 'writer', label: 'Writer', sub: 'cited brief', state: stepState(run, ['content.synthesize']) },
    { id: 'critic', label: 'Critic', sub: 'citations · numbers · judge', state: critic },
    { id: 'approval', label: 'Policy + human', sub: 'exact-step approval', state: approval },
    { id: 'operator', label: 'Operator', sub: 'outbox · tracker', state: stepState(run, ['app.message', 'task.create']) },
    {
      id: 'learn',
      label: 'Learn',
      sub: 'lesson + insights',
      state: status === 'completed' ? 'done' : status === 'failed' ? 'error' : 'idle',
    },
  ]
}

const W = 104
const H = 64
const GAP = 20
const TOP = 58

export function AgentGraph({ run }: { run: RunDetail }) {
  const nodes = buildNodes(run)
  const replans = Number(run.context?._replans ?? 0)
  const width = nodes.length * (W + GAP) - GAP + 24
  const x = (index: number) => 12 + index * (W + GAP)
  const planner = nodes.findIndex((n) => n.id === 'planner')
  const critic = nodes.findIndex((n) => n.id === 'critic')

  return (
    <div className="scroll-thin overflow-x-auto" role="img" aria-label="Agent pipeline state">
      {/* Scales to the card width; below ~900px it keeps its size and scrolls horizontally. */}
      <svg
        viewBox={`0 0 ${width} ${TOP + H + 40}`}
        className="block h-auto w-full"
        style={{ minWidth: 900 }}
        preserveAspectRatio="xMinYMin meet"
      >
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" fill="var(--faint)" />
          </marker>
          <marker id="arrow-warn" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" fill="var(--warn)" />
          </marker>
        </defs>

        {/* replan feedback loop (critic / failed tool → planner) */}
        <path
          d={`M ${x(critic) + W / 2} ${TOP} C ${x(critic) + W / 2} 20, ${x(planner) + W / 2} 20, ${x(planner) + W / 2} ${TOP - 2}`}
          fill="none"
          stroke={replans ? 'var(--warn)' : 'var(--line-strong)'}
          strokeWidth={replans ? 1.75 : 1}
          strokeDasharray="4 4"
          markerEnd={replans ? 'url(#arrow-warn)' : 'url(#arrow)'}
        />
        <text x={(x(planner) + x(critic) + W) / 2} y={18} textAnchor="middle" fontSize="11" fill={replans ? 'var(--warn)' : 'var(--faint)'}>
          {replans ? `replanned ${replans}× from observations` : 'replan loop (≤ 2) on tool error or failed grounding'}
        </text>

        {nodes.slice(0, -1).map((node, index) => {
          const next = nodes[index + 1]
          const active = node.state === 'done' && (next.state === 'active' || next.state === 'warn')
          const done = node.state === 'done' && next.state === 'done'
          return (
            <line
              key={`${node.id}-edge`}
              x1={x(index) + W}
              y1={TOP + H / 2}
              x2={x(index + 1) - 3}
              y2={TOP + H / 2}
              stroke={active ? 'var(--info)' : done ? 'var(--ok)' : 'var(--line-strong)'}
              strokeWidth={active || done ? 2 : 1.25}
              className={clsx(active && 'edge-active')}
              markerEnd="url(#arrow)"
            />
          )
        })}

        {nodes.map((node, index) => {
          const style = STATE_STYLE[node.state]
          return (
            <g key={node.id} transform={`translate(${x(index)}, ${TOP})`}>
              <title>{`${node.label}: ${style.label}`}</title>
              {(node.state === 'active' || node.state === 'warn') && (
                <rect width={W} height={H} rx={12} fill="none" stroke={style.ring} strokeWidth={2} className="pulse-ring" />
              )}
              <rect
                width={W}
                height={H}
                rx={12}
                fill={style.fill}
                stroke={style.ring}
                strokeWidth={node.state === 'idle' || node.state === 'skipped' ? 1 : 1.75}
                strokeDasharray={node.state === 'skipped' ? '3 3' : undefined}
              />
              <rect width={W} height={H} rx={12} fill="var(--panel)" opacity={node.state === 'skipped' ? 0.4 : 0} />
              <text x={W / 2} y={24} textAnchor="middle" fontSize="13" fontWeight={600} fill={style.text}>
                {node.label}
              </text>
              <text x={W / 2} y={41} textAnchor="middle" fontSize="10" fill="var(--muted)">
                {node.sub.length > 20 ? `${node.sub.slice(0, 19)}…` : node.sub}
              </text>
              <text x={W / 2} y={55} textAnchor="middle" fontSize="9.5" fontWeight={600} fill={style.ring === 'var(--line-strong)' || style.ring === 'var(--line)' ? 'var(--faint)' : style.ring}>
                {style.label.toUpperCase()}
              </text>
            </g>
          )
        })}

        <g transform={`translate(12, ${TOP + H + 22})`} fontSize="11" fill="var(--muted)">
          {(['done', 'active', 'warn', 'error', 'skipped'] as NodeState[]).map((state, index) => (
            <g key={state} transform={`translate(${index * 104}, 0)`}>
              <rect width={10} height={10} y={-9} rx={3} fill={STATE_STYLE[state].fill} stroke={STATE_STYLE[state].ring} />
              <text x={16}>{STATE_STYLE[state].label}</text>
            </g>
          ))}
        </g>
      </svg>
    </div>
  )
}
