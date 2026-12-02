import { useQuery } from '@tanstack/react-query'
import { Cpu, ExternalLink, KeyRound, Server } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardHeader, Field, inputCls, Skeleton } from '@/components/ui'
import { api, getToken, setToken } from '@/lib/api'

const FEATURE_DOC: Record<string, string> = {
  provider: 'Model provider (demo = deterministic offline planner, openai = any OpenAI-compatible endpoint)',
  model: 'Model answering plan / judge / writer calls',
  retrieval_mode: 'knowledge.search ranking: bm25 | dense | hybrid (RRF + MMR)',
  embeddings: 'Dense encoder: hashing (offline) or provider /embeddings',
  judge_mode: 'Semantic grounding judge: off | lexical | llm',
  judge_strict: 'If true, a semantically unsupported claim fails the critic',
  writer_mode: 'extractive (grounded by construction) or abstractive (LLM, then verified)',
  extended_tools: 'Registers data.analyze and task.create',
  memory_mode: 'bm25 or adaptive (relevance × quality × recency, pins)',
  auto_approve: 'Never enable outside tests',
  auth_required: 'Bearer token required for write endpoints',
}

export default function System() {
  const system = useQuery({ queryKey: ['system'], queryFn: api.system })
  const health = useQuery({ queryKey: ['health'], queryFn: api.health })
  const [token, setLocalToken] = useState(getToken())
  return (
    <>
      <PageHeader title="System" description="Runtime configuration and operational endpoints. Keys and endpoints are never exposed to the browser." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Feature flags" subtitle="Set with AI_WORKFORCE_* environment variables" icon={Cpu} />
          {!system.data ? (
            <Skeleton className="h-64" />
          ) : (
            <table className="w-full text-[13px]">
              <tbody>
                {Object.entries(system.data.features).map(([key, value]) => (
                  <tr key={key} className="border-t border-line first:border-0">
                    <td className="py-2 pr-3 align-top font-mono text-xs">{key}</td>
                    <td className="py-2 pr-3 align-top">
                      <Badge tone={value === true ? 'ok' : value === false ? 'neutral' : 'accent'}>{String(value)}</Badge>
                    </td>
                    <td className="py-2 text-xs text-muted">{FEATURE_DOC[key]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="Service" icon={Server} />
            <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-[13px]">
              <dt className="text-muted">Status</dt>
              <dd>{health.data?.status ?? '—'}</dd>
              <dt className="text-muted">Version</dt>
              <dd>{system.data?.version}</dd>
              <dt className="text-muted">Policy</dt>
              <dd>v{system.data?.policy_version}</dd>
              <dt className="text-muted">Tools</dt>
              <dd className="font-mono text-xs">{system.data?.tools.join(', ')}</dd>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              {[
                ['/docs', 'OpenAPI docs'],
                ['/metrics', 'Prometheus metrics'],
                ['/classic', 'Classic v2 dashboard'],
              ].map(([href, label]) => (
                <a key={href} href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-[13px] hover:bg-panel-2">
                  {label} <ExternalLink className="size-3.5" />
                </a>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="API token" subtitle="Only needed when the server sets AI_WORKFORCE_API_TOKEN" icon={KeyRound} />
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault()
                setToken(token.trim())
                toast.success(token.trim() ? 'Token saved in this browser' : 'Token cleared')
              }}
            >
              <Field label="Bearer token" htmlFor="token" hint="Stored in localStorage and sent only to this server.">
                <input id="token" type="password" value={token} onChange={(e) => setLocalToken(e.target.value)} className={inputCls} autoComplete="off" />
              </Field>
              <div className="flex justify-end">
                <Button type="submit">Save</Button>
              </div>
            </form>
          </Card>
        </div>
      </div>
    </>
  )
}
