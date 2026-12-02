import type { PlanStep, RunDetail, RunStatus, StepOutput } from './types'

export const STATUS_LABEL: Record<string, string> = {
  queued: 'Queued',
  running: 'Running',
  waiting_approval: 'Needs approval',
  completed: 'Completed',
  failed: 'Failed',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  pending: 'Pending',
}

export const TERMINAL: RunStatus[] = ['completed', 'failed', 'rejected', 'cancelled']

export function ago(iso: string | null | undefined): string {
  if (!iso) return '—'
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (seconds < 45) return 'just now'
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function ms(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  if (value < 1) return `${value.toFixed(2)} ms`
  if (value < 1000) return `${value.toFixed(value < 10 ? 1 : 0)} ms`
  return `${(value / 1000).toFixed(value < 10000 ? 2 : 1)} s`
}

export function pct(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  return `${(value * 100).toFixed(digits)}%`
}

export function usd(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'n/a'
  if (value === 0) return '$0.00'
  return value < 0.01 ? `$${value.toFixed(5)}` : `$${value.toFixed(3)}`
}

export const stepOutput = (run: RunDetail | undefined, tool: string): StepOutput | undefined =>
  run?.plan.find((step: PlanStep) => step.tool === tool && step.output)?.output ?? undefined

export const AGENT_OF_TOOL: Record<string, string> = {
  'knowledge.search': 'researcher',
  'data.calculate': 'analyst',
  'data.analyze': 'analyst',
  'content.synthesize': 'writer',
  'task.create': 'operator',
  'app.message': 'operator',
}

export function compact(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—'
  return Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}
