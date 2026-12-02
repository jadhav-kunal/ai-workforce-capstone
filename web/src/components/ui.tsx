import clsx from 'clsx'
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  CircleDashed,
  Clock,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { STATUS_LABEL } from '@/lib/format'
import type { Risk } from '@/lib/types'

export function Card({
  children,
  className,
  padded = true,
}: {
  children: ReactNode
  className?: string
  padded?: boolean
}) {
  return (
    <section
      className={clsx(
        'rounded-xl border border-line bg-panel shadow-card',
        padded && 'p-5',
        className,
      )}
    >
      {children}
    </section>
  )
}

export function CardHeader({
  title,
  subtitle,
  icon: Icon,
  action,
}: {
  title: ReactNode
  subtitle?: ReactNode
  icon?: LucideIcon
  action?: ReactNode
}) {
  return (
    <header className="mb-4 flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2.5">
        {Icon && (
          <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
            <Icon className="size-4" aria-hidden />
          </span>
        )}
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-fg">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
        </div>
      </div>
      {action}
    </header>
  )
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'

export function Button({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  loading,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  size?: 'sm' | 'md'
  icon?: LucideIcon
  loading?: boolean
}) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-9 px-3.5 text-sm',
        variant === 'primary' && 'bg-accent text-accent-fg hover:opacity-90',
        variant === 'secondary' && 'border border-line-strong bg-panel text-fg hover:bg-panel-2',
        variant === 'ghost' && 'text-muted hover:bg-panel-2 hover:text-fg',
        variant === 'danger' && 'border border-bad/30 bg-bad-soft text-bad hover:bg-bad/20',
        variant === 'success' && 'bg-ok text-white hover:opacity-90 dark:text-black',
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : Icon && <Icon className="size-4" aria-hidden />}
      {children}
    </button>
  )
}

const STATUS_STYLE: Record<string, { cls: string; icon: LucideIcon }> = {
  completed: { cls: 'bg-ok-soft text-ok', icon: CheckCircle2 },
  waiting_approval: { cls: 'bg-warn-soft text-warn', icon: ShieldAlert },
  running: { cls: 'bg-info-soft text-info', icon: Loader2 },
  queued: { cls: 'bg-panel-3 text-muted', icon: Clock },
  pending: { cls: 'bg-panel-3 text-muted', icon: CircleDashed },
  failed: { cls: 'bg-bad-soft text-bad', icon: XCircle },
  rejected: { cls: 'bg-bad-soft text-bad', icon: Ban },
  cancelled: { cls: 'bg-panel-3 text-muted', icon: Ban },
}

/** Status always ships as icon + text, never colour alone. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const style = STATUS_STYLE[status] ?? STATUS_STYLE.pending
  const Icon = style.icon
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium',
        style.cls,
        className,
      )}
    >
      <Icon className={clsx('size-3.5', status === 'running' && 'animate-spin')} aria-hidden />
      {STATUS_LABEL[status] ?? status}
    </span>
  )
}

export function RiskBadge({ risk }: { risk: Risk }) {
  const map = {
    low: { cls: 'bg-ok-soft text-ok', icon: ShieldCheck },
    medium: { cls: 'bg-warn-soft text-warn', icon: AlertTriangle },
    high: { cls: 'bg-bad-soft text-bad', icon: ShieldAlert },
  }[risk]
  const Icon = map.icon
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide', map.cls)}>
      <Icon className="size-3" aria-hidden />
      {risk} risk
    </span>
  )
}

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode
  tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'bad' | 'info'
  className?: string
}) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium',
        tone === 'neutral' && 'bg-panel-3 text-muted',
        tone === 'accent' && 'bg-accent-soft text-accent',
        tone === 'ok' && 'bg-ok-soft text-ok',
        tone === 'warn' && 'bg-warn-soft text-warn',
        tone === 'bad' && 'bg-bad-soft text-bad',
        tone === 'info' && 'bg-info-soft text-info',
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Kpi({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  icon?: LucideIcon
}) {
  return (
    <Card className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-[13px] text-muted">
        <span>{label}</span>
        {Icon && <Icon className="size-4 text-faint" aria-hidden />}
      </div>
      <div className="text-2xl font-semibold tracking-tight tabular-nums text-fg">{value}</div>
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </Card>
  )
}

export function Empty({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center">
      <Icon className="size-6 text-faint" aria-hidden />
      <p className="text-sm font-medium text-fg">{title}</p>
      {children && <div className="max-w-md text-[13px] text-muted">{children}</div>}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('skeleton rounded-lg', className)} />
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; label: string; count?: number }[]
  value: T
  onChange: (id: T) => void
}) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line scroll-thin">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
          className={clsx(
            '-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors',
            value === tab.id ? 'border-accent font-medium text-fg' : 'border-transparent text-muted hover:text-fg',
          )}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span className="rounded-full bg-panel-3 px-1.5 text-[11px] tabular-nums text-muted">{tab.count}</span>
          )}
        </button>
      ))}
    </div>
  )
}

export function Code({ value, className }: { value: unknown; className?: string }) {
  return (
    <pre
      className={clsx(
        'scroll-thin overflow-auto rounded-lg border border-line bg-panel-2 p-3 font-mono text-[12px] leading-relaxed text-fg',
        typeof value === 'string' && 'whitespace-pre-wrap break-words',
        className,
      )}
    >
      {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
    </pre>
  )
}

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string
  hint?: ReactNode
  error?: string | null
  children: ReactNode
  htmlFor?: string
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-fg">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-bad">
          {error}
        </p>
      ) : (
        hint && <p className="text-xs text-muted">{hint}</p>
      )}
    </div>
  )
}

export const inputCls =
  'w-full rounded-lg border border-line-strong bg-panel px-3 py-2 text-sm text-fg placeholder:text-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20'

export function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  description?: string
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-1">
      <span>
        <span className="block text-sm font-medium text-fg">{label}</span>
        {description && <span className="block text-xs text-muted">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={clsx(
          'relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors',
          checked ? 'bg-accent' : 'bg-panel-3 ring-1 ring-line-strong',
        )}
      >
        <span
          className={clsx(
            'absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-4' : 'translate-x-0',
          )}
        />
      </button>
    </label>
  )
}

export function Meter({ value, tone = 'accent', label }: { value: number; tone?: 'accent' | 'ok' | 'warn' | 'bad'; label?: string }) {
  const clamped = Math.max(0, Math.min(1, value))
  return (
    <div className="flex items-center gap-2" role="meter" aria-valuenow={Math.round(clamped * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel-3">
        <div
          className={clsx(
            'h-full rounded-full',
            tone === 'accent' && 'bg-accent',
            tone === 'ok' && 'bg-ok',
            tone === 'warn' && 'bg-warn',
            tone === 'bad' && 'bg-bad',
          )}
          style={{ width: `${clamped * 100}%` }}
        />
      </div>
      <span className="w-9 text-right text-xs tabular-nums text-muted">{Math.round(clamped * 100)}%</span>
    </div>
  )
}
