import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Info, RefreshCw, Sparkles, Users, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { formatFullDateTime, formatTokens } from '@/lib/format'

const DAY_MS = 86_400_000

/** 订阅后端就绪前的展示数据：接口接入后替换为查询结果即可。 */
function demoPlan() {
  const startAt = Date.now() - 3 * DAY_MS
  const endAt = startAt + 30 * DAY_MS
  return {
    tier: 'Lite',
    startAt: new Date(startAt).toISOString(),
    endAt: new Date(endAt).toISOString(),
    quotaTotal: 10_000_000,
    quotaUsed: 3_650_000,
  }
}

export function TidePlanPage() {
  const { t } = useTranslation('user')
  const navigate = useNavigate()
  const [scope, setScope] = useState<'personal' | 'team'>('personal')
  const [autoRenew, setAutoRenew] = useState(false)
  const [updatedAt, setUpdatedAt] = useState(() => new Date())
  const [refreshing, setRefreshing] = useState(false)
  const [usageRefreshing, setUsageRefreshing] = useState(false)
  const [plan, setPlan] = useState(demoPlan)

  const remainingDays = Math.max(
    0,
    Math.ceil((new Date(plan.endAt).getTime() - Date.now()) / DAY_MS),
  )
  const remainingRatio = 1 - plan.quotaUsed / plan.quotaTotal
  const remainingPercent = Math.round(remainingRatio * 1000) / 10

  function refresh() {
    setRefreshing(true)
    window.setTimeout(() => {
      setUpdatedAt(new Date())
      setRefreshing(false)
    }, 500)
  }

  /** 手动拉取最新额度（不做轮询）。订阅接口接入后这里改成真实请求。 */
  function refreshUsage() {
    if (usageRefreshing) return
    setUsageRefreshing(true)
    window.setTimeout(() => {
      setPlan(demoPlan())
      setUpdatedAt(new Date())
      setUsageRefreshing(false)
      toast.success(t('tidePlan.usage.refreshed'))
    }, 500)
  }

  function comingSoon() {
    toast.info(t('tidePlan.comingSoon'))
  }

  return (
    <>
      <PageHeader
        title={t('tidePlan.title')}
        description={t('tidePlan.description')}
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-0.5 rounded-control border border-border bg-bg-input p-0.5">
          {(['personal', 'team'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setScope(key)}
              className={cn(
                'h-7 rounded-[4px] px-3 text-[12.5px] transition-colors',
                scope === key
                  ? 'bg-bg-elevated text-fg shadow-[0_1px_2px_rgba(0,0,0,0.25)]'
                  : 'text-fg-tertiary hover:text-fg-secondary',
              )}
            >
              {t(`tidePlan.scope.${key}`)}
            </button>
          ))}
        </div>
        <Button variant="primary" onClick={() => navigate('/pricing')}>
          <Sparkles />
          {t('tidePlan.viewModels')}
        </Button>
      </div>

      {scope === 'team' ? (
        <Card className="flex flex-col items-center justify-center px-6 py-20 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-primary-subtle text-primary">
            <Users className="size-5" />
          </div>
          <h3 className="mt-4 text-[15px] font-semibold text-fg">
            {t('tidePlan.teamEmpty.title')}
          </h3>
          <p className="mt-1.5 max-w-sm text-[13px] text-fg-secondary">
            {t('tidePlan.teamEmpty.description')}
          </p>
          <Button variant="secondary" size="sm" className="mt-5" onClick={comingSoon}>
            {t('tidePlan.teamEmpty.action')}
          </Button>
        </Card>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          <Card className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-[17px] font-semibold leading-6 text-fg">
                  {t('tidePlan.plan.personal')}
                </h2>
                <Badge variant="primary" size="sm">
                  {t('tidePlan.plan.tier', { tier: plan.tier })}
                </Badge>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('tidePlan.plan.refresh')}
                onClick={refresh}
              >
                <RefreshCw className={cn(refreshing && 'animate-spin')} />
              </Button>
            </div>
            <p className="mt-1 text-[11.5px] text-fg-tertiary">
              {t('tidePlan.plan.lastUpdated', {
                time: formatFullDateTime(updatedAt.toISOString()),
              })}
            </p>

            <div className="my-4 h-px bg-border/70" />

            <div className="space-y-1.5">
              <InfoRow label={t('tidePlan.plan.status')}>
                <Badge variant="success" size="sm">
                  {t('tidePlan.plan.statusActive')}
                </Badge>
              </InfoRow>
              <InfoRow label={t('tidePlan.plan.remainingDays')}>
                {t('tidePlan.plan.days', { count: remainingDays })}
              </InfoRow>
              <InfoRow label={t('tidePlan.plan.startAt')}>
                {formatFullDateTime(plan.startAt)}
              </InfoRow>
              <InfoRow
                label={t('tidePlan.plan.endAt')}
                hint={
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Info className="size-3.5 text-fg-tertiary" />
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {t('tidePlan.plan.endAtHint')}
                    </TooltipContent>
                  </Tooltip>
                }
              >
                {formatFullDateTime(plan.endAt)}
              </InfoRow>
            </div>

            <div className="my-4 h-px bg-border/70" />

            <div className="flex items-center justify-between">
              <span className="text-[13px] text-fg-secondary">
                {t('tidePlan.plan.autoRenew')}
              </span>
              <Switch
                checked={autoRenew}
                onCheckedChange={(checked) => {
                  setAutoRenew(checked)
                  comingSoon()
                }}
              />
            </div>

            <div className="mt-5 flex items-center gap-2">
              <Button variant="secondary" className="flex-1" onClick={comingSoon}>
                {t('tidePlan.plan.upgrade')}
              </Button>
              <Button variant="primary" className="flex-1" onClick={comingSoon}>
                {t('tidePlan.plan.renew')}
              </Button>
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-semibold leading-6 text-fg">
                  {t('tidePlan.usage.title')}
                </h3>
                <p className="mt-1 text-[11.5px] text-fg-tertiary">
                  {t('tidePlan.plan.lastUpdated', {
                    time: formatFullDateTime(updatedAt.toISOString()),
                  })}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigate('/docs')}
              >
                <Zap />
                {t('tidePlan.usage.quickStart')}
              </Button>
            </div>

            <div className="mt-6">
              <h4 className="text-[15px] font-semibold text-fg">
                {t('tidePlan.usage.monthlyQuota')}
              </h4>
              <div className="mt-3 flex items-baseline gap-3">
                <span className="text-[12.5px] text-fg-secondary">
                  {t('tidePlan.usage.remaining')}
                </span>
                <span className="text-gradient-brand text-[26px] font-semibold leading-none tabular">
                  {remainingPercent}%
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className="bg-brand-gradient h-full rounded-full transition-[width] duration-500 ease-out"
                  style={{ width: `${remainingRatio * 100}%` }}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-fg-tertiary">
                <span>
                  {t('tidePlan.usage.resetAt', {
                    time: formatFullDateTime(plan.endAt),
                  })}
                </span>
                <span className="font-mono tabular">
                  {t('tidePlan.usage.tokens', {
                    used: formatTokens(plan.quotaUsed),
                    total: formatTokens(plan.quotaTotal),
                  })}
                </span>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-fg-tertiary">
                {t('tidePlan.previewHint')}
              </p>
              <Button
                variant="primary"
                size="sm"
                disabled={usageRefreshing}
                onClick={refreshUsage}
              >
                <RefreshCw className={cn(usageRefreshing && 'animate-spin')} />
                {t('tidePlan.usage.refreshQuota')}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </>
  )
}

function InfoRow({
  label,
  hint,
  children,
}: {
  label: string
  hint?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-[13px]">
      <span className="flex items-center gap-1.5 text-fg-secondary">
        {label}
        {hint}
      </span>
      <span className="tabular text-right text-fg">{children}</span>
    </div>
  )
}