import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { Info, RefreshCw, Sparkles, Users, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/page-header'
import { CopyButton } from '@/components/shared/copy-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { formatFullDateTime, formatTokens } from '@/lib/format'

/** Tide 端点：与 /v1 的按量计费分离，走每日免费额度。 */
const TIDE_BASE_URL = 'https://api.apinode.asia/tide/v1'

export function TidePlanPage() {
  const { t } = useTranslation('user')
  const navigate = useNavigate()
  const [scope, setScope] = useState<'personal' | 'team'>('personal')
  const [refreshingUsage, setRefreshingUsage] = useState(false)

  const planQuery = useQuery({
    queryKey: ['plan'],
    queryFn: endpoints.plan,
    staleTime: 30_000,
  })
  const plan = planQuery.data
  const limit = plan?.dailyTokens ?? 0
  const used = plan?.usedTokens ?? 0
  const remaining = plan?.remainingTokens ?? 0
  const resetAt = plan?.resetAt ?? new Date().toISOString()
  const ratio = limit > 0 ? remaining / limit : 0
  const percent = Math.round(ratio * 1000) / 10
  const updatedAt = new Date(planQuery.dataUpdatedAt || Date.now())

  async function refreshUsage() {
    if (refreshingUsage) return
    setRefreshingUsage(true)
    try {
      const result = await planQuery.refetch()
      if (result.error) {
        toast.error(errorMessage(result.error))
        return
      }
      toast.success(t('tidePlan.usage.refreshed'))
    } finally {
      setRefreshingUsage(false)
    }
  }

  function comingSoon() {
    toast.info(t('tidePlan.comingSoon'))
  }

  const lastUpdated = t('tidePlan.plan.lastUpdated', {
    time: formatFullDateTime(updatedAt.toISOString()),
  })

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
      ) : planQuery.isError ? (
        <Card className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <h3 className="text-[15px] font-semibold text-fg">
            {t('tidePlan.error.title')}
          </h3>
          <p className="mt-1.5 text-[13px] text-fg-secondary">
            {errorMessage(planQuery.error)}
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-5"
            onClick={() => void planQuery.refetch()}
          >
            {t('actions.retry')}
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
                  {t('tidePlan.plan.badge')}
                </Badge>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('tidePlan.plan.refresh')}
                onClick={() => void planQuery.refetch()}
              >
                <RefreshCw className={cn(planQuery.isFetching && 'animate-spin')} />
              </Button>
            </div>
            <p className="mt-1 text-[11.5px] text-fg-tertiary">{lastUpdated}</p>

            <div className="my-4 h-px bg-border/70" />

            <div className="space-y-1.5">
              <InfoRow label={t('tidePlan.plan.status')}>
                <Badge variant="success" size="sm">
                  {t('tidePlan.plan.statusActive')}
                </Badge>
              </InfoRow>
              <InfoRow label={t('tidePlan.plan.model')}>
                {plan?.modelName ?? '—'}
              </InfoRow>
              <InfoRow label={t('tidePlan.plan.dailyQuota')}>
                {t('tidePlan.plan.tokens', { count: formatTokens(limit) })}
              </InfoRow>
              <InfoRow label={t('tidePlan.plan.usedToday')}>
                {t('tidePlan.plan.tokens', { count: formatTokens(used) })}
              </InfoRow>
              <InfoRow
                label={t('tidePlan.plan.resetAt')}
                hint={
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Info className="size-3.5 text-fg-tertiary" />
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {t('tidePlan.plan.resetHint')}
                    </TooltipContent>
                  </Tooltip>
                }
              >
                {formatFullDateTime(resetAt)}
              </InfoRow>
            </div>

            <div className="my-4 h-px bg-border/70" />

            <div className="rounded-control border border-border bg-bg-input px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] uppercase tracking-[0.14em] text-fg-tertiary">
                  {t('tidePlan.plan.endpoint')}
                </span>
                <CopyButton value={TIDE_BASE_URL} />
              </div>
              <div className="mt-0.5 truncate font-mono text-[11.5px] text-fg">
                {TIDE_BASE_URL}
              </div>
            </div>

            <div className="mt-4 flex items-center gap-2">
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
                <p className="mt-1 text-[11.5px] text-fg-tertiary">{lastUpdated}</p>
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
                {t('tidePlan.usage.dailyQuota')}
              </h4>
              <div className="mt-3 flex items-baseline gap-3">
                <span className="text-[12.5px] text-fg-secondary">
                  {t('tidePlan.usage.remaining')}
                </span>
                <span className="text-gradient-brand text-[26px] font-semibold leading-none tabular">
                  {percent}%
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className="bg-brand-gradient h-full rounded-full transition-[width] duration-500 ease-out"
                  style={{ width: `${ratio * 100}%` }}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-fg-tertiary">
                <span>
                  {t('tidePlan.usage.resetAt', {
                    time: formatFullDateTime(resetAt),
                  })}
                </span>
                <span className="font-mono tabular">
                  {t('tidePlan.usage.tokens', {
                    used: formatTokens(used),
                    total: formatTokens(limit),
                  })}
                </span>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-end gap-3">
              <Button
                variant="primary"
                size="sm"
                disabled={refreshingUsage}
                onClick={refreshUsage}
              >
                <RefreshCw className={cn(refreshingUsage && 'animate-spin')} />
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