import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { History, Search } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Card, Empty, inputCls, Skeleton, StatusBadge } from '@/components/ui'
import { api } from '@/lib/api'
import { ago, STATUS_LABEL } from '@/lib/format'

const FILTERS = ['', 'completed', 'waiting_approval', 'running', 'failed', 'rejected', 'cancelled']

export default function Runs() {
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const runs = useQuery({ queryKey: ['runs', status, q], queryFn: () => api.runs({ limit: 200, status, q }), refetchInterval: 8000 })
  return (
    <>
      <PageHeader title="Run history" description="Every run is fully reconstructable from its stored plan, outputs, approvals, and audit events." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 size-4 text-faint" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search objective or ID" className={clsx(inputCls, 'w-72 pl-8')} aria-label="Search runs" />
        </div>
        {FILTERS.map((value) => (
          <button
            key={value || 'all'}
            onClick={() => setStatus(value)}
            className={clsx('rounded-full px-3 py-1 text-xs', status === value ? 'bg-accent text-accent-fg' : 'bg-panel-2 text-muted hover:text-fg')}
          >
            {value ? STATUS_LABEL[value] : 'All'}
          </button>
        ))}
      </div>
      <Card padded={false}>
        {runs.isLoading ? (
          <Skeleton className="m-4 h-64" />
        ) : !runs.data?.length ? (
          <div className="p-6">
            <Empty icon={History} title="No runs match" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Objective</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Plan</th>
                  <th className="px-4 py-2.5 font-medium">Quality</th>
                  <th className="px-4 py-2.5 font-medium">Created</th>
                </tr>
              </thead>
              <tbody>
                {runs.data.map((run) => (
                  <tr key={run.id} className="border-b border-line last:border-0 hover:bg-panel-2">
                    <td className="max-w-xl px-4 py-2.5">
                      <Link to={`/runs/${run.id}`} className="block truncate font-medium hover:text-accent">
                        {run.objective}
                      </Link>
                      <div className="flex gap-2 text-xs text-muted">
                        <span className="font-mono">{run.id}</span>
                        {run.context?.scenario && <Badge tone="accent">{run.context.scenario}</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-2.5"><StatusBadge status={run.status} /></td>
                    <td className="px-4 py-2.5 font-mono text-xs text-muted">{run.plan.map((s) => s.tool.split('.')[1]).join(' → ') || '—'}</td>
                    <td className="px-4 py-2.5 tabular-nums">{run.result?.review ? `${Math.round(run.result.review.quality_score * 100)}%` : '—'}</td>
                    <td className="px-4 py-2.5 text-muted">{ago(run.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}
