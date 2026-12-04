import type { Health, LogStatus, KeyStatus, UserStatus } from '@/types/api'
import { cn } from '@/lib/utils'

type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'info'

const toneClass: Record<Tone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-fg-tertiary',
  info: 'bg-info',
}

const healthMap: Record<Health, { tone: Tone; label: string }> = {
  healthy: { tone: 'success', label: '正常' },
  degraded: { tone: 'warning', label: '降级' },
  down: { tone: 'danger', label: '不可用' },
}

const logMap: Record<LogStatus, { tone: Tone; label: string }> = {
  success: { tone: 'success', label: '成功' },
  error: { tone: 'danger', label: '失败' },
  timeout: { tone: 'warning', label: '超时' },
}

const keyMap: Record<KeyStatus, { tone: Tone; label: string }> = {
  active: { tone: 'success', label: '启用' },
  disabled: { tone: 'neutral', label: '已禁用' },
  expired: { tone: 'warning', label: '已过期' },
}

const userStatusMap: Record<UserStatus, { tone: Tone; label: string }> = {
  active: { tone: 'success', label: '正常' },
  banned: { tone: 'danger', label: '已封禁' },
}

export function StatusDot({
  tone = 'neutral',
  className,
}: {
  tone?: Tone
  className?: string
}) {
  return (
    <span
      className={cn('inline-block size-1.5 shrink-0 rounded-full', toneClass[tone], className)}
    />
  )
}

export function HealthDot({ health }: { health: Health }) {
  const { tone, label } = healthMap[health]
  return (
    <span className="inline-flex items-center gap-1.5">
      <StatusDot tone={tone} />
      <span className="text-[12.5px] text-fg-secondary">{label}</span>
    </span>
  )
}

export function LogStatusBadge({ status }: { status: LogStatus }) {
  const { tone, label } = logMap[status]
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-fg-secondary">
      <StatusDot tone={tone} />
      {label}
    </span>
  )
}

export { healthMap, logMap, keyMap, userStatusMap }