import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { BookOpen, Database, FileUp, Plus, Search, ShieldAlert, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardHeader, Empty, Field, inputCls, Skeleton, Toggle } from '@/components/ui'
import { api } from '@/lib/api'
import type { SearchResult } from '@/lib/types'

const MODES = [
  { id: 'bm25', label: 'BM25 (sparse)' },
  { id: 'dense', label: 'Dense vectors' },
  { id: 'hybrid', label: 'Hybrid (RRF)' },
]

export default function Knowledge() {
  const client = useQueryClient()
  const collections = useQuery({ queryKey: ['collections'], queryFn: api.collections })
  const [selected, setSelected] = useState<string>('')
  const [name, setName] = useState('')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [query, setQuery] = useState('Who can approve a $600 refund?')
  const [mode, setMode] = useState('hybrid')
  const [diversify, setDiversify] = useState(true)
  const [includeQuarantined, setIncludeQuarantined] = useState(false)
  const [results, setResults] = useState<SearchResult | null>(null)

  useEffect(() => {
    if (!selected && collections.data?.length) setSelected(collections.data[0].id)
  }, [collections.data, selected])

  const documents = useQuery({ queryKey: ['documents', selected], queryFn: () => api.documents(selected), enabled: Boolean(selected) })
  const invalidate = () => {
    client.invalidateQueries({ queryKey: ['collections'] })
    client.invalidateQueries({ queryKey: ['documents'] })
  }

  const seed = useMutation({
    mutationFn: async () => {
      const corpora = await api.demoCorpora()
      return Promise.all(corpora.map((corpus) => api.seedCorpus(corpus.key)))
    },
    onSuccess: (seeded) => {
      setSelected(seeded[seeded.length - 1].id)
      invalidate()
      toast.success(`${seeded.length} demo knowledge bases ready`, {
        description: 'Support, incident response, procurement, and returns, each with documents and one poisoned source.',
      })
    },
  })
  const create = useMutation({
    mutationFn: () => api.createCollection(name),
    onSuccess: (collection) => {
      setName('')
      setSelected(collection.id)
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const ingest = useMutation({
    mutationFn: () => api.addDocument(selected, title, text),
    onSuccess: (doc) => {
      setTitle('')
      setText('')
      invalidate()
      if (doc.quarantined) toast.warning('Ingested but quarantined', { description: 'Injection score is above the policy threshold; it will not be retrieved.' })
      else toast.success(`Ingested ${doc.chunks} chunks`)
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const remove = useMutation({ mutationFn: (id: string) => api.deleteDocument(id), onSuccess: invalidate })
  const dropCollection = useMutation({
    mutationFn: (id: string) => api.deleteCollection(id),
    onSuccess: () => {
      setSelected('')
      invalidate()
    },
  })
  const search = useMutation({
    mutationFn: () => api.search(selected, { query, k: 5, mode, diversify, include_quarantined: includeQuarantined }),
    onSuccess: setResults,
    onError: (e: Error) => toast.error(e.message),
  })

  const onFile = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 400_000) return toast.error('Files up to 400 KB of text are supported')
    setTitle(file.name.replace(/\.[^.]+$/, ''))
    setText(await file.text())
  }

  const current = collections.data?.find((c) => c.id === selected)

  return (
    <>
      <PageHeader
        title="Knowledge base"
        description="Persistent RAG corpus: documents are scanned by guardrails, split into sentence-aware overlapping chunks, embedded, and retrieved with BM25 + dense vectors fused by Reciprocal Rank Fusion, then diversified with MMR."
        actions={
          <Button icon={Sparkles} loading={seed.isPending} onClick={() => seed.mutate()}>
            Load demo knowledge bases
          </Button>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader title="Collections" icon={Database} />
          {collections.isLoading ? (
            <Skeleton className="h-24" />
          ) : (
            <ul className="flex flex-col gap-1">
              {collections.data?.map((c) => (
                <li key={c.id}>
                  <button
                    onClick={() => {
                      setSelected(c.id)
                      setResults(null)
                    }}
                    className={clsx('w-full rounded-lg px-3 py-2 text-left', selected === c.id ? 'bg-accent-soft' : 'hover:bg-panel-2')}
                  >
                    <div className="text-sm font-medium">{c.name}</div>
                    <div className="text-xs text-muted">
                      {c.documents} docs · {c.chunks} chunks
                    </div>
                  </button>
                </li>
              ))}
              {!collections.data?.length && <li className="text-sm text-muted">No collections yet.</li>}
            </ul>
          )}
          <form
            className="mt-4 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim()) create.mutate()
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New collection" className={inputCls} aria-label="New collection name" />
            <Button type="submit" icon={Plus} aria-label="Create collection" />
          </form>
        </Card>

        {!current ? (
          <Empty icon={BookOpen} title="Create a collection or load the demo handbook">
            The demo includes a refund policy, a pilot retrospective, a cost model, and a vendor email carrying a prompt injection.
          </Empty>
        ) : (
          <div className="flex flex-col gap-6">
            <Card>
              <CardHeader
                title="Retrieval playground"
                subtitle="Compare sparse, dense, and hybrid ranking on the same query"
                icon={Search}
                action={
                  <Button variant="ghost" size="sm" icon={Trash2} onClick={() => confirm(`Delete “${current.name}”?`) && dropCollection.mutate(current.id)}>
                    Delete collection
                  </Button>
                }
              />
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  search.mutate()
                }}
              >
                <div className="flex gap-2">
                  <input value={query} onChange={(e) => setQuery(e.target.value)} className={inputCls} aria-label="Query" />
                  <Button type="submit" variant="primary" icon={Search} loading={search.isPending}>
                    Search
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex rounded-lg border border-line p-0.5" role="radiogroup" aria-label="Retrieval mode">
                    {MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        role="radio"
                        aria-checked={mode === m.id}
                        onClick={() => setMode(m.id)}
                        className={clsx('rounded-md px-3 py-1 text-xs', mode === m.id ? 'bg-accent text-accent-fg' : 'text-muted')}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <div className="w-56"><Toggle checked={diversify} onChange={setDiversify} label="MMR diversity" /></div>
                  <div className="w-64"><Toggle checked={includeQuarantined} onChange={setIncludeQuarantined} label="Include quarantined docs" /></div>
                </div>
              </form>
              {results && (
                <div className="mt-4">
                  <div className="mb-2 text-xs text-muted">
                    {results.results.length} of {results.candidates} chunks · embedder <span className="font-mono">{results.embedder}</span>
                    {results.excluded_documents.length > 0 && <> · excluded: {results.excluded_documents.join(', ')}</>}
                  </div>
                  <ol className="flex flex-col gap-2">
                    {results.results.map((r, i) => (
                      <li key={r.chunk_id} className="rounded-lg border border-line p-3">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="grid size-5 place-items-center rounded-full bg-accent text-[11px] font-semibold text-accent-fg">{i + 1}</span>
                          <span className="font-medium">{r.title}</span>
                          <span className="ml-auto flex gap-1.5 text-[11px]">
                            <Badge>BM25 #{r.scores.bm25_rank} · {r.scores.bm25.toFixed(2)}</Badge>
                            <Badge>dense #{r.scores.dense_rank} · {r.scores.dense.toFixed(2)}</Badge>
                            <Badge tone="accent">RRF {r.scores.rrf.toFixed(4)}</Badge>
                            {r.scores.mmr !== null && <Badge tone="info">MMR {r.scores.mmr.toFixed(2)}</Badge>}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[13px] text-muted">{r.content}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader title="Documents" subtitle="Risk = guardrail score at ingestion" icon={BookOpen} />
                <ul className="flex flex-col gap-2">
                  {documents.data?.map((d) => (
                    <li key={d.id} className={clsx('rounded-lg border p-3', d.risk >= 0.7 ? 'border-bad/40 bg-bad-soft' : 'border-line')}>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{d.title}</span>
                        {d.risk >= 0.7 ? (
                          <Badge tone="bad"><ShieldAlert className="size-3" /> quarantined</Badge>
                        ) : (
                          <Badge tone="ok">clean</Badge>
                        )}
                        <button onClick={() => remove.mutate(d.id)} className="ml-auto rounded p-1 text-muted hover:text-bad" aria-label={`Delete ${d.title}`}>
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                      <div className="mt-1 text-xs text-muted">
                        {d.chunks} chunks · {d.characters.toLocaleString()} chars · risk {d.risk.toFixed(2)}
                        {d.scan.pii ? ` · ${d.scan.pii} PII` : ''}
                      </div>
                      {d.scan.injection?.reasons?.length ? (
                        <div className="mt-1 text-xs text-bad">{d.scan.injection.reasons.map((r) => r.signal).join(' · ')}</div>
                      ) : null}
                    </li>
                  ))}
                  {!documents.data?.length && <li className="text-sm text-muted">No documents yet.</li>}
                </ul>
              </Card>
              <Card>
                <CardHeader title="Ingest a document" subtitle="Paste text or load a .txt / .md file" icon={FileUp} />
                <form
                  className="flex flex-col gap-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (text.trim()) ingest.mutate()
                  }}
                >
                  <Field label="Title" htmlFor="doc-title">
                    <input id="doc-title" value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} />
                  </Field>
                  <Field label="Text" htmlFor="doc-text">
                    <textarea id="doc-text" value={text} onChange={(e) => setText(e.target.value)} rows={7} className={inputCls} />
                  </Field>
                  <div className="flex items-center justify-between gap-2">
                    <label className="cursor-pointer text-[13px] text-accent hover:underline">
                      <input type="file" accept=".txt,.md,.csv,.json" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
                      Load from file…
                    </label>
                    <Button type="submit" variant="primary" loading={ingest.isPending} disabled={!text.trim()}>
                      Ingest
                    </Button>
                  </div>
                </form>
              </Card>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
