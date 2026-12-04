import { useTranslation } from 'react-i18next'
import type { Health, LogStatus, KeyStatus, UserStatus } from '@/types/api'
import i18n from '@/i18n'
import { cn } from '@/lib/utils'

type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'info'
type StatusMeta = { tone: Tone; label: string }

const toneClass: Record<Tone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-fg-tertiary',
  info: 'bg-info',
}

const healthMap: Record<Health, StatusMeta> = {
  healthy: {
    tone: 'success',
    get label() {
      return i18n.t('status.healthy')
    },
  },
  degraded: {
    tone: 'warning',
    get label() {
      return i18n.t('status.degraded')
    },
  },
  down: {
    tone: 'danger',
    get label() {
      return i18n.t('status.down')
    },
  },
}

const logMap: Record<LogStatus, StatusMeta> = {
  success: {
    tone: 'success',
    get label() {
      return i18n.t('status.success')
    },
  },
  error: {
    tone: 'danger',
    get label() {
      return i18n.t('status.error')
    },
  },
  timeout: {
    tone: 'warning',
    get label() {
      return i18n.t('status.timeout')
    },
  },
}

const keyMap: Record<KeyStatus, StatusMeta> = {
  active: {
    tone: 'success',
    get label() {
      return i18n.t('status.enabled')
    },
  },
  disabled: {
    tone: 'neutral',
    get label() {
      return i18n.t('status.disabled')
    },
  },
  expired: {
    tone: 'warning',
    get label() {
      return i18n.t('status.expired')
    },
  },
}

const userStatusMap: Record<UserStatus, StatusMeta> = {
  active: {
    tone: 'success',
    get label() {
      return i18n.t('status.userActive')
    },
  },
  banned: {
    tone: 'danger',
    get label() {
      return i18n.t('status.banned')
    },
  },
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
  const { t } = useTranslation()
  return (
    <span className="inline-flex items-center gap-1.5">
      <StatusDot tone={healthMap[health].tone} />
      <span className="text-[12.5px] text-fg-secondary">{t(`status.${health}`)}</span>
    </span>
  )
}

export function LogStatusBadge({ status }: { status: LogStatus }) {
  const { t } = useTranslation()
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-fg-secondary">
      <StatusDot tone={logMap[status].tone} />
      {t(`status.${status}`)}
    </span>
  )
}

export { healthMap, logMap, keyMap, userStatusMap }