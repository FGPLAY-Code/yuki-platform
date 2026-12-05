import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  CircleDollarSign,
  KeyRound,
  Megaphone,
  Wallet,
  Zap,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { PageHeader } from '@/components/shared/page-header'
import { StatCard } from '@/components/shared/stat-card'
import { SectionCard } from '@/components/shared/section-card'
import { ChartTooltip } from '@/components/shared/chart-tooltip'
import { logMap, StatusDot } from '@/components/shared/status-dot'
import { ModelBadge } from '@/components/shared/model-badge'
import { CopyButton } from '@/components/shared/copy-button'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { palette } from '@/lib/palette'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import {
  toModelShareUSD,
  toTrendUSD,
  toUsageLog,
} from '@/lib/adapters'
import {
  formatCompact,
  formatNumber,
  formatQuota,
  formatUSD,
} from '@/lib/format'

const shareColors = [
  palette.primary,
  palette.info,
  palette.success,
  palette.warning,
  palette.fgTertiary,
  palette.primaryBright,
]

export function DashboardPage() {
  const { t, i18n } = useTranslation('user')
  const navigate = useNavigate()
  const [range, setRange] = useState<7 | 30>(30)

  const dashboardQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: endpoints.dashboard,
  })
  const selfQuery = useQuery({
    queryKey: ['self'],
    queryFn: endpoints.self,
    staleTime: 60_000,
  })
  const publicSettings = useQuery({
    queryKey: ['settings', 'public'],
    queryFn: endpoints.publicSettings,
    staleTime: 120_000,
  })

  const today = new Intl.DateTimeFormat(i18n.language, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(new Date())

  if (dashboardQuery.isLoading) {
    return <PageLoading title={t('dashboard.title')} />
  }
  if (dashboardQuery.isError || !dashboardQuery.data) {
    return (
      <PageError
        message={errorMessage(dashboardQuery.error)}
        onRetry={() => void dashboardQuery.refetch()}
      />
    )
  }

  const data = dashboardQuery.data
  const fullTrend = toTrendUSD(data.trend)
  const trend = range === 30 ? fullTrend : fullTrend.slice(-7)
  const spendSpark = fullTrend.slice(-10).map((point) => point.spend)
  const requestSpark = fullTrend.slice(-10).map((point) => point.requests)
  const modelShare = toModelShareUSD(data.modelShare).map((item, index) => ({
    ...item,
    color: shareColors[index % shareColors.length],
  }))
  const totalModelSpend = modelShare.reduce((acc, item) => acc + item.amount, 0)
  const recentLogs = data.recentLogs.map(toUsageLog)
  const usedQuota = selfQuery.data?.usedQuota ?? 0

  const lastSpend = fullTrend[fullTrend.length - 1]?.spend ?? 0
  const prevSpend = fullTrend[fullTrend.length - 2]?.spend ?? 0
  const spendDelta =
    prevSpend > 0 ? ((lastSpend - prevSpend) / prevSpend) * 100 : null
  const estimatedDays =
    data.todaySpend > 0
      ? Math.max(1, Math.round(data.balance / data.todaySpend))
      : null
  const baseUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/v1` : '/v1'
  const curlSnippet = `curl ${baseUrl}/chat/completions \\
  -H "Authorization: Bearer $YUKI_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"gpt-4o","messages":[{"role":"user","content":"Hello"}]}'`

  return (
    <>
      <PageHeader
        title={t('dashboard.title')}
        description={t('dashboard.description', { date: today })}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate('/billing')}>
              <Wallet />
              {t('dashboard.actions.redeem')}
            </Button>
            <Button variant="primary" onClick={() => navigate('/keys?new=1')}>
              <KeyRound />
              {t('dashboard.actions.createKey')}
            </Button>
          </>
        }
      />

      {publicSettings.data?.announcement && (
        <div className="mb-4 flex items-start gap-2.5 rounded-card border border-info/20 bg-info/[0.05] px-4 py-2.5">
          <Megaphone className="mt-0.5 size-4 shrink-0 text-info" />
          <p className="text-[12px] leading-relaxed text-fg-secondary">
            {publicSettings.data.announcement}
          </p>
        </div>
      )}

      <Card className="mb-5 overflow-hidden">
        <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:p-6">
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-primary">
              {t('dashboard.quickStart.eyebrow')}
            </div>
            <h2 className="mt-1.5 text-[19px] font-semibold tracking-[-0.2px] text-fg">
              {t('dashboard.quickStart.title')}
            </h2>
            <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-fg-secondary">
              {t('dashboard.quickStart.description')}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button variant="primary" size="sm" onClick={() => navigate('/keys?new=1')}>
                <KeyRound />
                {t('dashboard.actions.createKey')}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => navigate('/docs')}>
                <BookOpen />
                {t('common:nav.docs')}
              </Button>
            </div>
            <div className="mt-4 flex items-center gap-2 rounded-control border border-border/70 bg-bg-input/60 px-3 py-2">
              <span className="text-[10px] uppercase tracking-wide text-fg-tertiary">
                Base URL
              </span>
              <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg-secondary">
                {baseUrl}
              </code>
              <CopyButton value={baseUrl} label={t('dashboard.quickStart.copyBase')} />
            </div>
          </div>

          <div className="overflow-hidden rounded-control border border-border/70 bg-bg-input/80">
            <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
              <span className="font-mono text-[10.5px] text-fg-tertiary">curl</span>
              <CopyButton value={curlSnippet} label={t('dashboard.quickStart.copyCode')} />
            </div>
            <pre className="whitespace-pre-wrap break-all p-3.5 font-mono text-[10.5px] leading-relaxed text-fg-secondary">
              {curlSnippet}
            </pre>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          label={t('dashboard.stats.balance.label')}
          value={formatQuota(data.balance)}
          hint={
            estimatedDays
              ? estimatedDays > 365
                ? t('dashboard.stats.balance.hintYear')
                : t('dashboard.stats.balance.hintDays', { count: estimatedDays })
              : t('dashboard.stats.balance.hintNoSpend')
          }
          icon={CircleDollarSign}
          accent
          footer={
            <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-3">
              <span className="text-[11.5px] text-fg-tertiary">
                {t('dashboard.stats.balance.used')}
              </span>
              <span className="font-mono text-[12px] tabular text-fg-secondary">
                {formatQuota(usedQuota)}
              </span>
            </div>
          }
        />
        <StatCard
          label={t('dashboard.stats.todaySpend.label')}
          value={formatQuota(data.todaySpend)}
          spark={spendSpark}
          trend={
            spendDelta === null
              ? undefined
              : {
                  value: `${Math.abs(spendDelta).toFixed(1)}%`,
                  positive: spendDelta >= 0,
                  label: t('dashboard.stats.todaySpend.vsYesterday'),
                }
          }
          hint={t('dashboard.stats.todaySpend.requests', {
            count: formatNumber(data.todayRequests),
          })}
          icon={Zap}
        />
        <StatCard
          label={t('dashboard.stats.monthRequests.label')}
          value={formatNumber(data.monthRequests)}
          spark={requestSpark}
          hint={t('dashboard.stats.monthRequests.hint', {
            successRate: data.successRate.toFixed(1),
            latency: data.avgLatencyMs,
          })}
          icon={Activity}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title={t('dashboard.trend.title')}
          description={t('dashboard.trend.description')}
          action={
            <div className="flex items-center rounded-control border border-border bg-bg-input p-0.5">
              {([7, 30] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={cn(
                    'h-6 rounded-[4px] px-2 text-[11.5px] transition-colors',
                    range === r
                      ? 'bg-bg-elevated text-fg shadow-[0_1px_2px_rgba(0,0,0,0.25)]'
                      : 'text-fg-tertiary hover:text-fg-secondary',
                  )}
                >
                  {t('dashboard.trend.days', { count: r })}
                </button>
              ))}
            </div>
          }
        >
          <div className="h-[248px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={trend}
                margin={{ top: 8, right: 4, left: -18, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="spend-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={palette.primary}
                      stopOpacity={0.26}
                    />
                    <stop
                      offset="100%"
                      stopColor={palette.primary}
                      stopOpacity={0}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="rgba(255,255,255,0.05)"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: palette.fgTertiary, fontSize: 10.5 }}
                  interval={range === 30 ? 4 : 0}
                  dy={6}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: palette.fgTertiary, fontSize: 10.5 }}
                  tickFormatter={(value: number) => `$${value.toFixed(1)}`}
                  width={52}
                />
                <Tooltip
                  cursor={{
                    stroke: 'rgba(185,167,230,0.35)',
                    strokeDasharray: '3 3',
                  }}
                  content={<ChartTooltip format={(v) => formatUSD(v)} />}
                />
                <Area
                  type="monotone"
                  dataKey="spend"
                  name={t('dashboard.trend.spend')}
                  stroke={palette.primary}
                  strokeWidth={2}
                  fill="url(#spend-fill)"
                  isAnimationActive={false}
                  activeDot={{
                    r: 3.5,
                    fill: palette.primary,
                    stroke: palette.bgBase,
                    strokeWidth: 2,
                  }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>

        <SectionCard
          title={t('dashboard.modelShare.title')}
          description={t('dashboard.modelShare.description')}
          action={
            <span className="rounded-tag border border-white/[0.06] bg-white/[0.04] px-1.5 py-0.5 text-[10.5px] text-fg-tertiary">
              {t('dashboard.modelShare.badge')}
            </span>
          }
        >
          {modelShare.length === 0 ? (
            <div className="py-16 text-center text-[12.5px] text-fg-tertiary">
              {t('dashboard.modelShare.empty')}
            </div>
          ) : (
            <>
              <div className="relative mx-auto h-[152px] w-full max-w-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={modelShare}
                      dataKey="amount"
                      nameKey="name"
                      innerRadius={52}
                      outerRadius={70}
                      paddingAngle={2}
                      stroke="none"
                      startAngle={90}
                      endAngle={-270}
                      isAnimationActive={false}
                    >
                      {modelShare.map((item) => (
                        <Cell key={item.name} fill={item.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={<ChartTooltip format={(v) => formatUSD(v)} />}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[10.5px] text-fg-tertiary">
                    {t('dashboard.modelShare.total')}
                  </span>
                  <span className="font-mono text-[20px] tabular text-fg">
                    {formatUSD(totalModelSpend)}
                  </span>
                </div>
              </div>

              <div className="mt-4 space-y-2.5">
                {modelShare.map((item) => (
                  <div key={item.name} className="flex items-center gap-2">
                    <span
                      className="size-1.5 shrink-0 rounded-full"
                      style={{ background: item.color }}
                    />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-fg-secondary">
                      {item.name === '其他'
                        ? t('dashboard.modelShare.other')
                        : item.name}
                    </span>
                    <span className="font-mono text-[11px] tabular text-fg-tertiary">
                      {totalModelSpend > 0
                        ? ((item.amount / totalModelSpend) * 100).toFixed(0)
                        : 0}
                      %
                    </span>
                    <span className="w-12 text-right font-mono text-[11.5px] tabular text-fg-secondary">
                      {formatUSD(item.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </SectionCard>
      </div>

      <Card className="mt-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-semibold text-fg">
              {t('dashboard.tokenShare.title')}
            </h3>
            <p className="mt-0.5 text-[12.5px] text-fg-secondary">
              {t('dashboard.tokenShare.description')}
            </p>
          </div>
          <span className="rounded-tag border border-white/[0.06] bg-white/[0.04] px-2 py-1 font-mono text-[11px] text-fg-tertiary">
            {t('dashboard.tokenShare.tokens', {
              value: data.totalTokens ?? 0,
            })}
          </span>
        </div>
        {!data.tokenShare || data.tokenShare.length === 0 ? (
          <div className="py-8 text-center text-[12.5px] text-fg-tertiary">
            {t('dashboard.tokenShare.empty')}
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {data.tokenShare.map((item) => (
              <div
                key={`${item.tokenId}-${item.name}`}
                className="flex items-center gap-3 rounded-control border border-border/60 px-3 py-2"
              >
                <KeyRound className="size-3.5 shrink-0 text-fg-tertiary" />
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-fg-secondary">
                  {item.name === 'Console'
                    ? t('dashboard.tokenShare.console')
                    : item.name}
                </span>
                <span className="font-mono text-[11px] tabular text-fg-tertiary">
                  {t('dashboard.tokenShare.requests', { value: item.requests })}
                </span>
                <span className="w-20 text-right font-mono text-[12px] tabular text-fg">
                  {formatQuota(item.spend)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="mt-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div>
            <h3 className="text-[15px] font-semibold text-fg">
              {t('dashboard.recent.title')}
            </h3>
            <p className="mt-0.5 text-[12.5px] text-fg-secondary">
              {t('dashboard.recent.description')}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/logs')}>
            {t('dashboard.recent.viewAll')}
            <ArrowUpRight className="size-3.5" />
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t('dashboard.table.time')}</TableHead>
              <TableHead>{t('dashboard.table.model')}</TableHead>
              <TableHead>{t('dashboard.table.tokens')}</TableHead>
              <TableHead>{t('dashboard.table.spend')}</TableHead>
              <TableHead>{t('dashboard.table.status')}</TableHead>
              <TableHead className="text-right">
                {t('dashboard.table.latency')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {recentLogs.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={6}
                  className="py-14 text-center text-[12.5px] text-fg-tertiary"
                >
                  {t('dashboard.recent.empty')}
                </TableCell>
              </TableRow>
            )}
            {recentLogs.map((log) => (
              <TableRow
                key={log.id}
                className="cursor-pointer"
                onClick={() => navigate('/logs')}
              >
                <TableCell className="font-mono text-[12px] tabular text-fg-tertiary">
                  {new Intl.DateTimeFormat(i18n.language, {
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  }).format(new Date(log.createdAt))}
                </TableCell>
                <TableCell>
                  <ModelBadge name={log.model} />
                </TableCell>
                <TableCell className="font-mono text-[12px] tabular">
                  {formatCompact(log.promptTokens)}
                  <span className="mx-1 text-fg-tertiary">/</span>
                  {formatCompact(log.completionTokens)}
                </TableCell>
                <TableCell className="font-mono text-[12px] tabular text-fg">
                  {formatQuota(log.quota)}
                </TableCell>
                <TableCell>
                  <span className="inline-flex items-center gap-1.5 text-[12.5px]">
                    <StatusDot tone={logMap[log.status].tone} />
                    {t(`status.log.${log.status}`)}
                  </span>
                </TableCell>
                <TableCell className="text-right font-mono text-[12px] tabular">
                  {log.latencyMs}ms
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  )
}

function PageLoading({ title }: { title: string }) {
  const { t } = useTranslation('user')
  return (
    <div>
      <PageHeader title={title} description={t('dashboard.loading')} />
      <div className="grid gap-4 md:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <Card key={index} className="h-[148px] animate-pulse bg-bg-card/60" />
        ))}
      </div>
      <Card className="mt-4 h-[320px] animate-pulse bg-bg-card/60" />
    </div>
  )
}

function PageError({
  message,
  onRetry,
}: {
  message: string
  onRetry: () => void
}) {
  const { t } = useTranslation('user')
  return (
    <div>
      <PageHeader
        title={t('dashboard.title')}
        description={t('dashboard.error')}
      />
      <Card className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <p className="text-[13px] text-fg-secondary">{message}</p>
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {t('actions.retry')}
        </Button>
      </Card>
    </div>
  )
}