import type {
  Approval,
  CaseStudy,
  Collection,
  DemoCorpus,
  Evaluation,
  KDocument,
  Lesson,
  Policy,
  Run,
  RunDetail,
  ScanReport,
  SearchResult,
  SystemInfo,
  Telemetry,
  Tool,
  Trace,
} from './types'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

const TOKEN_KEY = 'aw-api-token'
export const getToken = () => localStorage.getItem(TOKEN_KEY) ?? ''
export const setToken = (value: string) =>
  value ? localStorage.setItem(TOKEN_KEY, value) : localStorage.removeItem(TOKEN_KEY)

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  // Every request carries a timeout so a stalled socket can never pin a query in "fetching"
  // (which would also suspend its polling); callers' abort signals are honoured too.
  const timeout = AbortSignal.timeout(init.method && init.method !== 'GET' ? 60_000 : 15_000)
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  const response = await fetch(path, { ...init, headers, signal, cache: 'no-store' })
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`
    try {
      const body = await response.json()
      const detail = body?.detail
      message = typeof detail === 'string' ? detail : Array.isArray(detail) ? detail.map((d) => d.msg).join('; ') : message
    } catch {
      /* not JSON */
    }
    throw new ApiError(response.status, message)
  }
  const type = response.headers.get('content-type') ?? ''
  return (type.includes('json') ? response.json() : response.text()) as Promise<T>
}

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })

export const api = {
  health: () => request<{ status: string; version: string; provider: string; model: string }>('/health'),
  system: () => request<SystemInfo>('/api/system'),
  telemetry: () => request<Telemetry>('/api/telemetry'),
  tools: () => request<Tool[]>('/api/tools'),

  runs: (params: { limit?: number; status?: string; q?: string } = {}) => {
    const search = new URLSearchParams()
    search.set('limit', String(params.limit ?? 50))
    if (params.status) search.set('status', params.status)
    if (params.q) search.set('q', params.q)
    return request<Run[]>(`/api/runs?${search}`)
  },
  run: (id: string, signal?: AbortSignal) => request<RunDetail>(`/api/runs/${id}`, { signal }),
  trace: (id: string) => request<Trace>(`/api/runs/${id}/trace`),
  createRun: (objective: string, context: Record<string, unknown>) =>
    post<Run>('/api/runs', { objective, context, start: true }),
  approve: (id: string, stepId: string, approved: boolean) =>
    post<Run>(`/api/runs/${id}/approval`, { step_id: stepId, approved }),
  cancel: (id: string) => post<Run>(`/api/runs/${id}/cancel`),
  replay: (id: string) => post<Run>(`/api/runs/${id}/replay`),
  feedback: (id: string, rating: 1 | -1, comment = '') =>
    post<{ lessons_adjusted: number }>(`/api/runs/${id}/feedback`, { rating, comment }),
  approvals: (signal?: AbortSignal) => request<Approval[]>('/api/approvals', { signal }),
  recentEvents: (limit = 40) => request<import('./types').RunEvent[]>(`/api/events/recent?limit=${limit}`),

  collections: () => request<Collection[]>('/api/knowledge/collections'),
  createCollection: (name: string, description = '') =>
    post<Collection>('/api/knowledge/collections', { name, description }),
  seedDemo: () => post<Collection>('/api/knowledge/demo'),
  demoCorpora: () => request<DemoCorpus[]>('/api/knowledge/demos'),
  seedCorpus: (key: string) => post<Collection>(`/api/knowledge/demos/${key}`),
  cases: () => request<CaseStudy[]>('/api/cases'),
  deleteCollection: (id: string) => request(`/api/knowledge/collections/${id}`, { method: 'DELETE' }),
  documents: (id: string) => request<KDocument[]>(`/api/knowledge/collections/${id}/documents`),
  addDocument: (id: string, title: string, text: string) =>
    post<KDocument & { quarantined: boolean }>(`/api/knowledge/collections/${id}/documents`, { title, text }),
  deleteDocument: (id: string) => request(`/api/knowledge/documents/${id}`, { method: 'DELETE' }),
  search: (id: string, body: { query: string; k: number; mode: string; include_quarantined?: boolean; diversify?: boolean }) =>
    post<SearchResult>(`/api/knowledge/collections/${id}/search`, body),

  memory: () => request<Lesson[]>('/api/memory'),
  recall: (query: string) => post<Lesson[]>('/api/memory/search', { query, limit: 5 }),
  updateMemory: (id: number, patch: { pinned?: boolean; score?: number }) =>
    request<Lesson>(`/api/memory/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteMemory: (id: number) => request(`/api/memory/${id}`, { method: 'DELETE' }),

  policy: () => request<Policy>('/api/policy'),
  savePolicy: (policy: Policy) => request<Policy>('/api/policy', { method: 'PUT', body: JSON.stringify(policy) }),
  scan: (text: string, allowed_recipient?: string) =>
    post<ScanReport>('/api/guardrails/scan', { text, allowed_recipient: allowed_recipient || null }),

  evaluations: () => request<Evaluation[]>('/api/evaluations'),
}
