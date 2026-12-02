import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Command } from 'cmdk'
import {
  Activity,
  BookOpen,
  Brain,
  Briefcase,
  FlaskConical,
  Gauge,
  History,
  Inbox,
  Moon,
  PlusCircle,
  Search,
  Server,
  ShieldCheck,
  Sun,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { SCENARIOS } from '@/lib/scenarios'
import { useActivityStream } from '@/lib/stream'

const NAV: { to: string; label: string; icon: LucideIcon; group: string }[] = [
  { to: '/', label: 'Mission control', icon: Gauge, group: 'Operate' },
  { to: '/cases', label: 'Case studies', icon: Briefcase, group: 'Operate' },
  { to: '/new', label: 'New run', icon: PlusCircle, group: 'Operate' },
  { to: '/runs', label: 'Run history', icon: History, group: 'Operate' },
  { to: '/approvals', label: 'Approvals', icon: Inbox, group: 'Operate' },
  { to: '/knowledge', label: 'Knowledge base', icon: BookOpen, group: 'Intelligence' },
  { to: '/memory', label: 'Memory', icon: Brain, group: 'Intelligence' },
  { to: '/governance', label: 'Governance', icon: ShieldCheck, group: 'Control' },
  { to: '/evaluation', label: 'Evaluation', icon: FlaskConical, group: 'Control' },
  { to: '/system', label: 'System', icon: Server, group: 'Control' },
]

function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? 'light')
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('aw-theme', theme)
  }, [theme])
  return [theme, () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))] as const
}

export function Layout({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const [theme, toggleTheme] = useTheme()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const { data: approvals } = useQuery({ queryKey: ['approvals'], queryFn: ({ signal }) => api.approvals(signal), refetchInterval: 15000 })
  const { data: health } = useQuery({ queryKey: ['health'], queryFn: api.health, refetchInterval: 30000 })
  const { data: cases } = useQuery({ queryKey: ['cases'], queryFn: api.cases, staleTime: Infinity })
  const connected = useActivityStream((event) => {
    if (event.type === 'approval.requested') {
      toast.warning('Human decision required', {
        description: String(event.payload.title ?? 'A high-risk step is waiting for you'),
        action: { label: 'Review', onClick: () => navigate(`/runs/${event.run_id}`) },
      })
    } else if (event.type === 'policy.denied') {
      toast.error('Policy blocked a step', { description: (event.payload.reasons ?? []).join('; ') })
    } else if (event.type === 'run.failed') {
      toast.error('Run failed', { description: String(event.payload.error ?? '').slice(0, 140) })
    }
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const groups = [...new Set(NAV.map((item) => item.group))]
  const pending = approvals?.length ?? 0

  return (
    <div className="flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-panel focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-panel md:flex">
        <div className="flex items-center gap-2.5 px-4 py-4">
          <div className="grid size-8 place-items-center rounded-lg bg-accent text-accent-fg">
            <Activity className="size-4.5" aria-hidden />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight">AI Workforce</div>
            <div className="text-[11px] text-muted">Governed agent console</div>
          </div>
        </div>
        <button
          onClick={() => setPaletteOpen(true)}
          className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-line bg-panel-2 px-2.5 py-1.5 text-[13px] text-muted hover:text-fg"
        >
          <Search className="size-3.5" aria-hidden /> Search or jump…
          <kbd className="ml-auto rounded border border-line-strong px-1 font-mono text-[10px]">⌘K</kbd>
        </button>
        <nav className="scroll-thin flex-1 overflow-y-auto px-2 pb-4" aria-label="Primary">
          {groups.map((group) => (
            <div key={group} className="mt-3">
              <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-faint">{group}</div>
              {NAV.filter((item) => item.group === group).map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors',
                      isActive ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:bg-panel-2 hover:text-fg',
                    )
                  }
                >
                  <item.icon className="size-4" aria-hidden />
                  {item.label}
                  {item.to === '/approvals' && pending > 0 && (
                    <span className="ml-auto rounded-full bg-warn px-1.5 text-[11px] font-semibold tabular-nums text-black">
                      {pending}
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="border-t border-line px-4 py-3 text-xs text-muted">
          <div className="flex items-center gap-1.5">
            <span className={clsx('size-2 rounded-full', connected ? 'bg-ok' : 'bg-faint')} aria-hidden />
            {connected ? 'Live stream connected' : 'Reconnecting…'}
          </div>
          <div className="mt-1 truncate">
            {health ? (health.provider === 'demo' ? 'Offline demo · scripted' : `Live · ${health.model}`) : '—'}
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-panel/80 px-4 backdrop-blur md:px-6">
          <div className="flex items-center gap-2 md:hidden">
            <Activity className="size-5 text-accent" aria-hidden />
            <span className="font-semibold">AI Workforce</span>
          </div>
          <div className="hidden text-[13px] text-muted md:block">
            Plan → validate → execute → verify → approve → learn
          </div>
          <div className="flex items-center gap-2">
            {pending > 0 && (
              <button
                onClick={() => navigate('/approvals')}
                className="inline-flex items-center gap-1.5 rounded-full bg-warn-soft px-2.5 py-1 text-xs font-medium text-warn"
              >
                <Inbox className="size-3.5" aria-hidden /> {pending} awaiting you
              </button>
            )}
            <button
              onClick={() => navigate('/new')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-[13px] font-medium text-accent-fg hover:opacity-90"
            >
              <PlusCircle className="size-4" aria-hidden /> New run
            </button>
            <button
              onClick={toggleTheme}
              className="grid size-8 place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-fg"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b border-line bg-panel px-2 py-1.5 md:hidden" aria-label="Primary mobile">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                clsx('whitespace-nowrap rounded-md px-2.5 py-1 text-[13px]', isActive ? 'bg-accent-soft text-accent' : 'text-muted')
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <main id="main" className="scroll-thin flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1400px] px-4 py-6 md:px-8">{children}</div>
        </main>
      </div>

      <Command.Dialog
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        label="Command palette"
        className="fixed left-1/2 top-[18%] z-50 w-[min(620px,92vw)] -translate-x-1/2 overflow-hidden rounded-xl border border-line-strong bg-panel shadow-2xl"
        overlayClassName="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]"
      >
        <Command.Input
          placeholder="Jump to a page or launch a scenario…"
          className="w-full border-b border-line bg-transparent px-4 py-3 text-sm outline-none placeholder:text-faint"
        />
        <Command.List className="scroll-thin max-h-[360px] overflow-y-auto p-2">
          <Command.Empty className="px-3 py-6 text-center text-sm text-muted">No matches.</Command.Empty>
          <Command.Group heading="Pages" className="text-[11px] text-faint [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5">
            {NAV.map((item) => (
              <Command.Item
                key={item.to}
                value={`page ${item.label}`}
                onSelect={() => {
                  navigate(item.to)
                  setPaletteOpen(false)
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-fg data-[selected=true]:bg-accent-soft data-[selected=true]:text-accent"
              >
                <item.icon className="size-4" aria-hidden /> {item.label}
              </Command.Item>
            ))}
          </Command.Group>
          <Command.Group heading="Case studies" className="text-[11px] text-faint [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5">
            {(cases ?? []).flatMap((study) =>
              study.examples.map((example) => (
                <Command.Item
                  key={example.id}
                  value={`case ${example.id} ${example.title} ${study.title}`}
                  onSelect={() => {
                    navigate(`/new?case=${example.id}`)
                    setPaletteOpen(false)
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-fg data-[selected=true]:bg-accent-soft data-[selected=true]:text-accent"
                >
                  <span className="w-8 font-mono text-xs text-muted">{example.id}</span>
                  {example.title}
                  <span className="ml-auto truncate text-xs text-muted">{study.organization.split(' (')[0]}</span>
                </Command.Item>
              )),
            )}
          </Command.Group>
          <Command.Group heading="Scenarios" className="text-[11px] text-faint [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5">
            {SCENARIOS.map((scenario) => (
              <Command.Item
                key={scenario.id}
                value={`scenario ${scenario.id} ${scenario.title} ${scenario.concept}`}
                onSelect={() => {
                  navigate(`/new?scenario=${scenario.id}`)
                  setPaletteOpen(false)
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-fg data-[selected=true]:bg-accent-soft data-[selected=true]:text-accent"
              >
                <span className="w-8 font-mono text-xs text-muted">{scenario.id}</span>
                {scenario.title}
                <span className="ml-auto text-xs text-muted">{scenario.concept}</span>
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command.Dialog>
    </div>
  )
}
