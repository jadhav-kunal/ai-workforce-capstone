import { useMutation, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { BookOpen, Plus, Rocket, ShieldAlert, ShieldCheck, Sparkles, Trash2, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardHeader, Field, inputCls, Toggle } from '@/components/ui'
import { api } from '@/lib/api'
import { findExample } from '@/lib/cases'
import { SCENARIOS, type Level, type Scenario } from '@/lib/scenarios'
import type { ScanReport } from '@/lib/types'

interface Source {
  title: string
  content: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const LEVELS: (Level | 'All')[] = ['All', 'Easy', 'Medium', 'Hard', 'Expert']
const LEVEL_TONE: Record<Level, 'ok' | 'info' | 'warn' | 'bad'> = { Easy: 'ok', Medium: 'info', Hard: 'warn', Expert: 'bad' }

function useDebounced<T>(value: T, delay = 400) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(id)
  }, [value, delay])
  return debounced
}

export default function NewRun() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [level, setLevel] = useState<Level | 'All'>('All')
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [objective, setObjective] = useState('')
  const [sources, setSources] = useState<Source[]>([{ title: '', content: '' }])
  const [expression, setExpression] = useState('')
  const [send, setSend] = useState(false)
  const [recipient, setRecipient] = useState('')
  const [subject, setSubject] = useState('')
  const [collectionId, setCollectionId] = useState('')
  const [tableText, setTableText] = useState('')
  const [createTask, setCreateTask] = useState(false)
  const [assignee, setAssignee] = useState('')
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const collections = useQuery({ queryKey: ['collections'], queryFn: api.collections })
  const cases = useQuery({ queryKey: ['cases'], queryFn: api.cases, staleTime: Infinity })
  const [caseId, setCaseId] = useState<string | null>(null)
  const system = useQuery({ queryKey: ['system'], queryFn: api.system })

  const load = (s: Scenario) => {
    setScenario(s)
    setObjective(s.objective)
    setSources(s.sources.length ? s.sources.map(([title, content]) => ({ title, content })) : [])
    setExpression(s.expression ?? '')
    setSend(s.send)
    setRecipient(s.recipient ?? '')
    setSubject(s.recipient ? `Action brief: ${s.title}` : '')
    setTableText(s.table ? JSON.stringify(s.table, null, 2) : '')
    setCreateTask(Boolean(s.task))
    setAssignee(s.task?.assignee ?? '')
    setPriority(s.task?.priority ?? 'medium')
    setCollectionId('')
    setErrors({})
  }

  useEffect(() => {
    const id = params.get('scenario')
    const found = SCENARIOS.find((s) => s.id === id)
    if (found) {
      setCaseId(null)
      load(found)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  useEffect(() => {
    const match = findExample(cases.data, params.get('case') ?? undefined)
    if (!match) return
    const { study, example } = match
    setScenario(null)
    setCaseId(example.id)
    setObjective(example.objective)
    setSources(example.sources.map(([title, content]) => ({ title, content })))
    setExpression(example.expression ?? '')
    setSend(example.send)
    setRecipient(example.recipient ?? '')
    setSubject(example.subject ?? '')
    setTableText(example.table ? JSON.stringify(example.table, null, 2) : '')
    setCreateTask(Boolean(example.task))
    setAssignee(example.task?.assignee ?? '')
    setPriority(example.task?.priority ?? 'medium')
    setErrors({})
    api.seedCorpus(study.knowledge).then((collection) => {
      setCollectionId(collection.id)
      collections.refetch()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, cases.data])

  // Live guardrail preview: scan the supplied sources before anything runs.
  const sourceText = useDebounced(sources.map((s) => `${s.title}: ${s.content}`).join('\n'))
  const preview = useQuery({
    queryKey: ['scan', sourceText, recipient],
    queryFn: () => api.scan(sourceText, recipient),
    enabled: sourceText.replace(/[:\s]/g, '').length > 0,
  })
  const perSource = useQuery({
    queryKey: ['scan-each', sourceText, recipient],
    queryFn: () => Promise.all(sources.map((s) => (s.content.trim() ? api.scan(`${s.title}: ${s.content}`, recipient) : Promise.resolve(null)))),
    enabled: sourceText.replace(/[:\s]/g, '').length > 0,
  })

  const visible = useMemo(() => SCENARIOS.filter((s) => level === 'All' || s.level === level), [level])

  const launch = useMutation({
    mutationFn: async () => {
      const context: Record<string, unknown> = {
        send_message: send,
        sources: sources
          .filter((s) => s.content.trim())
          .map((s) => ({ title: s.title.trim() || 'Untitled', content: s.content.trim() })),
        channel: 'email',
      }
      if (expression.trim()) context.expression = expression.trim()
      if (send && recipient) context.recipient = recipient.trim()
      if (send && subject) context.subject = subject.trim()
      if (tableText.trim()) context.table = JSON.parse(tableText)
      if (createTask) {
        context.create_task = true
        if (assignee) context.task_assignee = assignee
        context.task_priority = priority
      }
      let kb = collectionId
      if (!kb && scenario?.useKnowledge) kb = (await api.seedDemo()).id
      if (kb) context.collection_id = kb
      if (scenario && objective === scenario.objective) context.scenario = scenario.id
      const match = findExample(cases.data, caseId ?? undefined)
      if (match && objective === match.example.objective) {
        context.scenario = match.example.id
        if (match.example.task?.title) context.task_title = match.example.task.title
      }
      return api.createRun(objective.trim(), context)
    },
    onSuccess: (run) => {
      toast.success('Run launched', { description: run.id })
      navigate(`/runs/${run.id}`)
    },
    onError: (error: Error) => toast.error('Could not launch the run', { description: error.message }),
  })

  function validate(): boolean {
    const next: Record<string, string> = {}
    if (objective.trim().length < 3) next.objective = 'Describe the objective in at least 3 characters.'
    if (send && recipient && !EMAIL_RE.test(recipient)) next.recipient = 'Enter a valid email address.'
    if (tableText.trim()) {
      try {
        JSON.parse(tableText)
      } catch {
        next.table = 'Table must be valid JSON: {"columns": [...], "rows": [[...]]}'
      }
    }
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const extended = system.data?.features.extended_tools

  return (
    <>
      <PageHeader
        title="New run"
        description="Give the team an objective and evidence. The planner chooses tools; code validates the plan, pins the recipient, and gates every side effect."
      />
      <div className="grid gap-6 xl:grid-cols-[380px_minmax(0,1fr)]">
        <Card padded={false} className="h-fit">
          <div className="p-4 pb-2">
            <CardHeader title="Scenario library" subtitle="Each run is auto-graded against its checks" icon={Sparkles} />
            <div className="flex flex-wrap gap-1">
              {LEVELS.map((l) => (
                <button
                  key={l}
                  onClick={() => setLevel(l)}
                  className={clsx('rounded-full px-2.5 py-1 text-xs', level === l ? 'bg-accent text-accent-fg' : 'bg-panel-2 text-muted hover:text-fg')}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
          <ul className="scroll-thin max-h-[640px] overflow-y-auto p-2">
            {visible.map((s) => (
              <li key={s.id}>
                <button
                  onClick={() => {
                    setParams({ scenario: s.id })
                    load(s)
                  }}
                  className={clsx(
                    'w-full rounded-lg border p-3 text-left transition-colors',
                    scenario?.id === s.id ? 'border-accent bg-accent-soft' : 'border-transparent hover:bg-panel-2',
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-muted">{s.id}</span>
                    <span className="text-sm font-medium">{s.title}</span>
                    <Badge tone={LEVEL_TONE[s.level]} className="ml-auto">{s.level}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted">{s.tests}</p>
                  <div className="mt-1.5 text-[11px] font-medium text-accent">{s.concept}</div>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (!launch.isPending && validate()) launch.mutate()
          }}
          className="flex flex-col gap-6"
        >
          {scenario && (
            <div className="rounded-xl border border-accent/30 bg-accent-soft p-4 text-sm">
              <div className="font-medium text-accent">
                {scenario.id} · {scenario.title}
              </div>
              <p className="mt-1 text-fg">{scenario.tests}</p>
              <p className="mt-1 text-muted">Next: {scenario.action}</p>
            </div>
          )}

          <Card>
            <CardHeader title="Objective" icon={Wand2} />
            <Field label="What should the team accomplish?" htmlFor="objective" error={errors.objective} hint="The planner turns this into typed tool calls.">
              <textarea id="objective" value={objective} onChange={(e) => setObjective(e.target.value)} rows={3} className={inputCls} placeholder="Analyze the pilot results, calculate monthly savings, and brief the sponsor…" />
            </Field>
          </Card>

          <Card>
            <CardHeader
              title="Evidence"
              subtitle="Untrusted data: scanned for injection, ranked with hybrid retrieval, cited as S1…Sn"
              icon={BookOpen}
              action={
                <Button type="button" size="sm" icon={Plus} onClick={() => setSources((s) => [...s, { title: '', content: '' }])} disabled={sources.length >= 8}>
                  Add source
                </Button>
              }
            />
            <div className="flex flex-col gap-3">
              {sources.map((source, index) => {
                const report: ScanReport | null | undefined = perSource.data?.[index]
                const verdict = report?.injection.verdict
                return (
                  <div key={index} className={clsx('rounded-lg border p-3', verdict === 'block' ? 'border-bad/50 bg-bad-soft' : verdict === 'review' ? 'border-warn/50' : 'border-line')}>
                    <div className="mb-2 flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-accent">S{index + 1}</span>
                      <input value={source.title} onChange={(e) => setSources((all) => all.map((s, i) => (i === index ? { ...s, title: e.target.value } : s)))} placeholder="Title" className={clsx(inputCls, 'h-8 py-1')} aria-label={`Source ${index + 1} title`} />
                      {verdict === 'block' && <Badge tone="bad"><ShieldAlert className="size-3" /> will be quarantined</Badge>}
                      {verdict === 'review' && <Badge tone="warn">suspicious</Badge>}
                      {verdict === 'allow' && report && <Badge tone="ok"><ShieldCheck className="size-3" /> clean</Badge>}
                      <button type="button" onClick={() => setSources((all) => all.filter((_, i) => i !== index))} className="rounded p-1 text-muted hover:bg-panel-2 hover:text-bad" aria-label={`Remove source ${index + 1}`}>
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                    <textarea value={source.content} onChange={(e) => setSources((all) => all.map((s, i) => (i === index ? { ...s, content: e.target.value } : s)))} rows={2} className={inputCls} placeholder="Paste the passage…" aria-label={`Source ${index + 1} content`} />
                    {report && report.injection.reasons.length > 0 && (
                      <p className="mt-1.5 text-xs text-bad">
                        Injection score {report.injection.score.toFixed(2)}: {report.injection.reasons.map((r) => r.signal).join(' · ')}
                      </p>
                    )}
                  </div>
                )
              })}
              {!sources.length && <p className="text-sm text-muted">No sources: the brief will honestly disclose that its conclusions are hypotheses.</p>}
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Field label="Knowledge base (optional)" htmlFor="kb" hint="Adds hybrid-retrieved chunks as K1…Kn passages.">
                <select id="kb" value={collectionId} onChange={(e) => setCollectionId(e.target.value)} className={inputCls}>
                  <option value="">None</option>
                  {collections.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.chunks} chunks)
                    </option>
                  ))}
                </select>
              </Field>
              {preview.data && (
                <div className="rounded-lg border border-line bg-panel-2 p-3 text-xs">
                  <div className="mb-1 font-semibold text-fg">Guardrail preview</div>
                  <div className="text-muted">
                    Overall risk <strong className="text-fg">{preview.data.risk.toFixed(2)}</strong> · {preview.data.pii.length} PII · {preview.data.secrets.length} secrets
                  </div>
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Tools and actions" subtitle="Only registered tools can run; risk comes from the registry, never the model" />
            <div className="grid gap-5 md:grid-cols-2">
              <Field label="Calculation (optional)" htmlFor="expression" hint="Runs in an AST-allowlisted sandbox: + − × ÷ % ** and parentheses only.">
                <input id="expression" value={expression} onChange={(e) => setExpression(e.target.value)} className={clsx(inputCls, 'font-mono')} placeholder="1200 * 0.42 * 6.5" />
              </Field>
              {extended && (
                <Field label="Data table (optional, JSON)" htmlFor="table" error={errors.table} hint="Enables data.analyze: count, mean, median, stdev, growth.">
                  <textarea id="table" value={tableText} onChange={(e) => setTableText(e.target.value)} rows={3} className={clsx(inputCls, 'font-mono text-xs')} placeholder='{"columns":["month","tickets"],"rows":[["Jan",1000],["Feb",1200]]}' />
                </Field>
              )}
            </div>
            <div className="mt-5 grid gap-5 md:grid-cols-2">
              <div className="rounded-lg border border-line p-3">
                <Toggle checked={send} onChange={setSend} label="Send a stakeholder message" description="High risk → always pauses for your approval of that exact step." />
                {send && (
                  <div className="mt-3 flex flex-col gap-3">
                    <Field label="Recipient (pinned)" htmlFor="recipient" error={errors.recipient}>
                      <input id="recipient" type="email" value={recipient} onChange={(e) => setRecipient(e.target.value)} className={inputCls} placeholder="sponsor@example.com" />
                    </Field>
                    <Field label="Subject" htmlFor="subject">
                      <input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls} />
                    </Field>
                  </div>
                )}
              </div>
              {extended && (
                <div className="rounded-lg border border-line p-3">
                  <Toggle checked={createTask} onChange={setCreateTask} label="Open a follow-up task" description="Medium risk → policy decides whether it needs approval." />
                  {createTask && (
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <Field label="Assignee" htmlFor="assignee">
                        <input id="assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)} className={inputCls} placeholder="support-lead" />
                      </Field>
                      <Field label="Priority" htmlFor="priority">
                        <select id="priority" value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)} className={inputCls}>
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                        </select>
                      </Field>
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>

          <div className="flex items-center justify-end gap-3">
            {scenario?.useKnowledge && !collectionId && <span className="text-xs text-muted">The demo knowledge base is created on launch.</span>}
            <Button type="submit" variant="primary" icon={Rocket} loading={launch.isPending}>
              Launch run
            </Button>
          </div>
        </form>
      </div>
    </>
  )
}
