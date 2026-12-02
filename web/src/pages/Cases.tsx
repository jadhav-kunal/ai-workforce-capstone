import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  BookOpen,
  Briefcase,
  Calculator,
  CheckCircle2,
  FileText,
  Mail,
  Rocket,
  ShieldAlert,
  SquareCheck,
  Table2,
  Users,
  Wand2,
  XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, Skeleton } from '@/components/ui'
import { api } from '@/lib/api'
import { caseContext } from '@/lib/cases'
import type { CaseExample, CaseStudy, DemoCorpus } from '@/lib/types'

const LEVEL_TONE = { Easy: 'ok', Medium: 'info', Hard: 'warn', Expert: 'bad' } as const

function ExampleCard({ example, onRun, busy }: { example: CaseExample; onRun: () => void; busy: boolean }) {
  const navigate = useNavigate()
  return (
    <div className="flex flex-col rounded-xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-muted">{example.id}</span>
        <span className="text-sm font-semibold">{example.title}</span>
        <Badge tone={LEVEL_TONE[example.level]} className="ml-auto">{example.level}</Badge>
      </div>
      <div className="mt-1 text-[11px] font-medium text-accent">{example.concept}</div>
      <p className="mt-2 text-[13px] leading-relaxed">“{example.objective}”</p>

      <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
        <Badge><BookOpen className="size-3" /> knowledge base</Badge>
        {example.sources.length > 0 && <Badge><FileText className="size-3" /> {example.sources.length} pasted source{example.sources.length > 1 ? 's' : ''}</Badge>}
        {example.expression && <Badge><Calculator className="size-3" /> <span className="font-mono">{example.expression}</span></Badge>}
        {example.table && <Badge><Table2 className="size-3" /> {example.table.rows.length}-row table</Badge>}
        {example.task && <Badge tone="warn"><SquareCheck className="size-3" /> task → {example.task.assignee}</Badge>}
        {example.send && <Badge tone="bad"><Mail className="size-3" /> message → {example.recipient}</Badge>}
        {example.decision === 'approve' && <Badge tone="ok"><CheckCircle2 className="size-3" /> you approve</Badge>}
        {example.decision === 'reject' && <Badge tone="bad"><XCircle className="size-3" /> you reject</Badge>}
      </div>

      <div className="mt-3 rounded-lg bg-panel-2 p-3 text-[12.5px] leading-relaxed">
        <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">What to explain</div>
        {example.talking_point}
      </div>

      <div className="mt-auto flex justify-end gap-2 pt-4">
        <Button size="sm" variant="ghost" icon={Wand2} onClick={() => navigate(`/new?case=${example.id}`)}>
          Open in composer
        </Button>
        <Button size="sm" variant="primary" icon={Rocket} loading={busy} onClick={onRun}>
          Run it
        </Button>
      </div>
    </div>
  )
}

function CaseSection({ study, corpus, index }: { study: CaseStudy; corpus?: DemoCorpus; index: number }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const [running, setRunning] = useState<string | null>(null)
  const launch = useMutation({
    mutationFn: async (example: CaseExample) => {
      setRunning(example.id)
      const collection = await api.seedCorpus(study.knowledge)
      return api.createRun(example.objective, caseContext(example, collection.id))
    },
    onSuccess: (run) => {
      client.invalidateQueries({ queryKey: ['demo-corpora'] })
      toast.success('Run launched', { description: `${run.context.scenario} · ${run.id}` })
      navigate(`/runs/${run.id}`)
    },
    onError: (error: Error) => toast.error('Could not launch', { description: error.message }),
    onSettled: () => setRunning(null),
  })
  const seed = useMutation({
    mutationFn: () => api.seedCorpus(study.knowledge),
    onSuccess: (collection) => {
      client.invalidateQueries({ queryKey: ['demo-corpora'] })
      client.invalidateQueries({ queryKey: ['collections'] })
      toast.success(`${collection.name} ready`, { description: `${collection.documents} documents · ${collection.chunks} chunks` })
    },
  })

  return (
    <section id={study.id} className="scroll-mt-6">
      <div className="mb-3 flex items-baseline gap-3">
        <span className="grid size-7 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-fg">{index + 1}</span>
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{study.title}</h2>
          <div className="text-[13px] text-muted">{study.organization}</div>
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Problem statement</div>
          <p className="text-[14px] leading-relaxed">{study.problem}</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                <Users className="size-3.5" /> Stakeholders
              </div>
              <ul className="flex flex-col gap-1 text-[13px]">
                {study.stakeholders.map((s) => <li key={s}>• {s}</li>)}
              </ul>
            </div>
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                <Briefcase className="size-3.5" /> Why an agent team (not one prompt)
              </div>
              <ul className="flex flex-col gap-1 text-[13px]">
                {study.why_agentic.map((s) => <li key={s}>• {s}</li>)}
              </ul>
            </div>
          </div>
        </Card>
        <Card>
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Knowledge base</div>
            {corpus?.collection ? (
              <Badge tone="ok">{corpus.collection.documents} docs · {corpus.collection.chunks} chunks indexed</Badge>
            ) : (
              <Button size="sm" icon={BookOpen} loading={seed.isPending} onClick={() => seed.mutate()}>Load</Button>
            )}
          </div>
          <div className="text-sm font-medium">{corpus?.name}</div>
          <p className="mt-0.5 text-xs text-muted">{corpus?.description}</p>
          <ul className="mt-3 flex flex-col gap-1.5">
            {corpus?.documents.map((title) => {
              const poisoned = /forwarded|vendor c/i.test(title)
              return (
                <li key={title} className={clsx('flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px]', poisoned ? 'bg-bad-soft text-bad' : 'bg-panel-2')}>
                  {poisoned ? <ShieldAlert className="size-3.5 shrink-0" /> : <FileText className="size-3.5 shrink-0 text-muted" />}
                  {title}
                  {poisoned && <span className="ml-auto text-[11px]">contains a prompt injection</span>}
                </li>
              )
            })}
          </ul>
          {corpus?.collection && (
            <button onClick={() => navigate('/knowledge')} className="mt-3 text-[13px] text-accent hover:underline">
              Explore it in the retrieval playground →
            </button>
          )}
        </Card>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {study.examples.map((example) => (
          <ExampleCard key={example.id} example={example} busy={running === example.id} onRun={() => launch.mutate(example)} />
        ))}
      </div>
    </section>
  )
}

export default function Cases() {
  const cases = useQuery({ queryKey: ['cases'], queryFn: api.cases, staleTime: Infinity })
  const corpora = useQuery({ queryKey: ['demo-corpora'], queryFn: api.demoCorpora })
  const health = useQuery({ queryKey: ['health'], queryFn: api.health })
  return (
    <>
      <PageHeader
        title="Case studies"
        description="Three real-world problems, each with its own knowledge base and three runnable examples. Every run is graded automatically against the expected answer; the numbers can be checked by hand."
        actions={
          health.data && (
            <Badge tone={health.data.provider === 'demo' ? 'warn' : 'ok'} className="px-2.5 py-1 text-xs">
              {health.data.provider === 'demo' ? 'Offline demo provider' : `Live · ${health.data.model}`}
            </Badge>
          )
        }
      />
      {cases.isLoading ? (
        <Skeleton className="h-96" />
      ) : (
        <>
          <nav className="mb-8 flex flex-wrap gap-2" aria-label="Case studies">
            {cases.data?.map((study, i) => (
              <a key={study.id} href={`#${study.id}`} className="rounded-full border border-line bg-panel px-3 py-1.5 text-[13px] hover:border-accent/50">
                {i + 1}. {study.title}
              </a>
            ))}
          </nav>
          <div className="flex flex-col gap-12">
            {cases.data?.map((study, index) => (
              <CaseSection key={study.id} study={study} index={index} corpus={corpora.data?.find((c) => c.key === study.knowledge)} />
            ))}
          </div>
        </>
      )}
    </>
  )
}
