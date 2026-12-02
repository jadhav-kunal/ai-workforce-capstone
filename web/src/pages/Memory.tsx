import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Brain, Pin, PinOff, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardHeader, Empty, inputCls, Meter, Skeleton } from '@/components/ui'
import { api } from '@/lib/api'
import { ago } from '@/lib/format'
import type { Lesson } from '@/lib/types'

export default function Memory() {
  const client = useQueryClient()
  const lessons = useQuery({ queryKey: ['memory'], queryFn: api.memory })
  const [query, setQuery] = useState('support assistant refund brief')
  const [recalled, setRecalled] = useState<Lesson[] | null>(null)
  const recall = useMutation({ mutationFn: () => api.recall(query), onSuccess: setRecalled })
  const update = useMutation({
    mutationFn: ({ id, pinned }: { id: number; pinned: boolean }) => api.updateMemory(id, { pinned }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['memory'] }),
  })
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteMemory(id),
    onSuccess: () => client.invalidateQueries({ queryKey: ['memory'] }),
  })

  return (
    <>
      <PageHeader
        title="Long-term memory"
        description="Episodic lessons written by the critic after each completed run. Recall ranks by BM25 relevance × lesson quality × recency decay (14-day half-life); pinned lessons get a boost; human 👍/👎 feedback moves scores. Lessons are advisory: they can never change tools, risk, or policy."
      />
      <Card className="mb-6">
        <CardHeader title="Recall playground" subtitle="What the manager would hand the planner for this objective" icon={Search} />
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            recall.mutate()
          }}
        >
          <input value={query} onChange={(e) => setQuery(e.target.value)} className={inputCls} aria-label="Objective to recall for" />
          <Button type="submit" variant="primary" icon={Search} loading={recall.isPending}>
            Recall
          </Button>
        </form>
        {recalled && (
          <ol className="mt-4 flex flex-col gap-2">
            {recalled.map((lesson, index) => (
              <li key={lesson.id} className="rounded-lg border border-line p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="grid size-5 place-items-center rounded-full bg-accent text-[11px] font-semibold text-accent-fg">{index + 1}</span>
                  <span className="min-w-0 flex-1">{lesson.lesson}</span>
                </div>
                {lesson.recall && (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                    <Badge>BM25 {lesson.recall.relevance.toFixed(2)}</Badge>
                    <Badge>quality {lesson.score.toFixed(2)}</Badge>
                    <Badge>decay ×{lesson.recall.decay.toFixed(2)}</Badge>
                    {lesson.pinned && <Badge tone="accent">pinned +0.25</Badge>}
                    <Badge tone="info">final {lesson.recall.final.toFixed(3)}</Badge>
                  </div>
                )}
              </li>
            ))}
            {!recalled.length && <li className="text-sm text-muted">No lesson shares terms with this objective.</li>}
          </ol>
        )}
      </Card>

      <Card padded={false}>
        <div className="p-5 pb-0">
          <CardHeader title="Lessons" subtitle={`${lessons.data?.length ?? 0} stored`} icon={Brain} />
        </div>
        {lessons.isLoading ? (
          <Skeleton className="m-5 h-40" />
        ) : !lessons.data?.length ? (
          <div className="p-5">
            <Empty icon={Brain} title="No lessons yet">Complete a run and the critic will write one.</Empty>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {lessons.data.map((lesson) => (
              <li key={lesson.id} className="flex flex-wrap items-start gap-4 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm">{lesson.lesson}</p>
                  {lesson.insights.length > 0 && (
                    <ul className="mt-1.5 flex flex-col gap-0.5 text-xs text-muted">
                      {lesson.insights.map((insight) => (
                        <li key={insight}>• {insight}</li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-1.5 flex flex-wrap gap-2 text-xs text-muted">
                    <Link to={`/runs/${lesson.source_run_id}`} className="font-mono hover:text-accent">{lesson.source_run_id}</Link>
                    <span>· {ago(lesson.created_at)}</span>
                    <span>· recalled {lesson.uses}×</span>
                    {lesson.pinned && <Badge tone="accent">pinned</Badge>}
                  </div>
                </div>
                <div className="w-40">
                  <div className="mb-1 text-[11px] text-muted">quality score</div>
                  <Meter value={lesson.score} tone={lesson.score >= 0.7 ? 'ok' : 'warn'} label="Lesson score" />
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" icon={lesson.pinned ? PinOff : Pin} onClick={() => update.mutate({ id: lesson.id, pinned: !lesson.pinned })} aria-label={lesson.pinned ? 'Unpin' : 'Pin'} />
                  <Button size="sm" variant="ghost" icon={Trash2} onClick={() => remove.mutate(lesson.id)} aria-label="Delete lesson" />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
