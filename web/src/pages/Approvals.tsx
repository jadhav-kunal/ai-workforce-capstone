import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Inbox, XCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, Empty, RiskBadge, Skeleton } from '@/components/ui'
import { api } from '@/lib/api'
import { ago } from '@/lib/format'

export default function Approvals() {
  const client = useQueryClient()
  const approvals = useQuery({ queryKey: ['approvals'], queryFn: ({ signal }) => api.approvals(signal), refetchInterval: 5000 })
  const decide = useMutation({
    mutationFn: ({ runId, stepId, approved }: { runId: string; stepId: string; approved: boolean }) => api.approve(runId, stepId, approved),
    onSuccess: (run) => {
      toast.success(run.status === 'rejected' ? 'Rejected — no side effect' : 'Approved and executed')
      client.invalidateQueries({ queryKey: ['approvals'] })
      client.invalidateQueries({ queryKey: ['runs'] })
    },
    onError: (error: Error) => toast.error(error.message),
  })
  return (
    <>
      <PageHeader
        title="Approvals inbox"
        description="Approval binds to one run and one step. Sources cannot grant it, the model cannot request a different recipient, and a rejection is final."
      />
      {approvals.isLoading ? (
        <Skeleton className="h-40" />
      ) : !approvals.data?.length ? (
        <Empty icon={Inbox} title="Nothing waiting for you">
          Runs pause here whenever policy routes a step to a human (high-risk by default; medium-risk if you lower the threshold).
        </Empty>
      ) : (
        <div className="flex flex-col gap-4">
          {approvals.data.map((item) => (
            <Card key={item.run_id}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 max-w-3xl">
                  <Link to={`/runs/${item.run_id}`} className="font-medium hover:text-accent">
                    {item.objective}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className="font-mono">{item.run_id}</span> · waiting {ago(item.updated_at)}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{item.step.title}</span>
                    <span className="font-mono text-xs text-muted">{item.step.tool}</span>
                    <RiskBadge risk={item.step.risk} />
                    {item.grounding?.passed !== undefined && (
                      <Badge tone={item.grounding.passed ? 'ok' : 'warn'}>{item.grounding.passed ? 'critic verified' : 'critic flagged'}</Badge>
                    )}
                  </div>
                  <div className="mt-2 font-mono text-xs text-muted">{JSON.stringify(item.step.arguments)}</div>
                  {item.policy && <div className="mt-1 text-xs text-muted">{item.policy.reasons.join(' · ')}</div>}
                </div>
                <div className="flex gap-2">
                  <Button variant="danger" icon={XCircle} disabled={decide.isPending} onClick={() => decide.mutate({ runId: item.run_id, stepId: item.step.id, approved: false })}>
                    Reject
                  </Button>
                  <Button variant="success" icon={CheckCircle2} disabled={decide.isPending} onClick={() => decide.mutate({ runId: item.run_id, stepId: item.step.id, approved: true })}>
                    Approve
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}
