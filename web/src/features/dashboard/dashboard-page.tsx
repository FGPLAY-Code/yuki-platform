import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  ArrowUpRight,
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
import { LogStatusBadge } from '@/components/shared/status-dot'
import { ModelBadge } from '@/components/shared/model-badge'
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

  const today = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(new Date())

  if (dashboardQuery.isLoading) {
    return <PageLoading title="仪表盘" />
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

  return (
    <>
      <PageHeader
        title="仪表盘"
        description={`${today} · 你的模型调用一切正常。`}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate('/billing')}>
              <Wallet />
              兑换额度
            </Button>
            <Button variant="primary" onClick={() => navigate('/keys?new=1')}>
              <KeyRound />
              创建密钥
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

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          label="剩余额度"
          value={formatQuota(data.balance)}
          hint={
            estimatedDays
              ? estimatedDays > 365
                ? '按今日消费估算，可用超过 1 年'
                : `按今日消费估算，可用约 ${estimatedDays} 天`
              : '今日暂无消费'
          }
          icon={CircleDollarSign}
          accent
          footer={
            <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-3">
              <span className="text-[11.5px] text-fg-tertiary">已用</span>
              <span className="font-mono text-[12px] tabular text-fg-secondary">
                {formatQuota(usedQuota)}
              </span>
            </div>
          }
        />
        <StatCard
          label="今日消费"
          value={formatQuota(data.todaySpend)}
          spark={spendSpark}
          trend={
            spendDelta === null
              ? undefined
              : {
                  value: `${Math.abs(spendDelta).toFixed(1)}%`,
                  positive: spendDelta >= 0,
                  label: '较昨日',
                }
          }
          hint={`${formatNumber(data.todayRequests)} 次请求`}
          icon={Zap}
        />
        <StatCard
          label="本月请求"
          value={formatNumber(data.monthRequests)}
          spark={requestSpark}
          hint={`成功率 ${data.successRate.toFixed(1)}% · 平均延迟 ${data.avgLatencyMs}ms`}
          icon={Activity}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title="消费趋势"
          description="按 UTC 自然日聚合，单位 USD"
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
                  {r} 天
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
                  name="消费"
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
          title="模型消费占比"
          description="本月累计"
          action={
            <span className="rounded-tag border border-white/[0.06] bg-white/[0.04] px-1.5 py-0.5 text-[10.5px] text-fg-tertiary">
              本月
            </span>
          }
        >
          {modelShare.length === 0 ? (
            <div className="py-16 text-center text-[12.5px] text-fg-tertiary">
              本月还没有消费记录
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
                  <span className="text-[10.5px] text-fg-tertiary">总消费</span>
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
                      {item.name}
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

      <Card className="mt-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div>
            <h3 className="text-[15px] font-semibold text-fg">最近请求</h3>
            <p className="mt-0.5 text-[12.5px] text-fg-secondary">
              实时写入的调用流水，点击行查看详情
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/logs')}>
            查看全部
            <ArrowUpRight className="size-3.5" />
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>时间</TableHead>
              <TableHead>模型</TableHead>
              <TableHead>Tokens（输入 / 输出）</TableHead>
              <TableHead>消费</TableHead>
              <TableHead>状态</TableHead>
              <TableHead className="text-right">延迟</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {recentLogs.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={6}
                  className="py-14 text-center text-[12.5px] text-fg-tertiary"
                >
                  还没有请求记录，创建密钥后调用一次试试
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
                  {new Intl.DateTimeFormat('zh-CN', {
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
                  <LogStatusBadge status={log.status} />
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
  return (
    <div>
      <PageHeader title={title} description="正在加载实时数据…" />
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
  return (
    <div>
      <PageHeader title="仪表盘" description="无法加载数据" />
      <Card className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <p className="text-[13px] text-fg-secondary">{message}</p>
        <Button variant="secondary" size="sm" onClick={onRetry}>
          重试
        </Button>
      </Card>
    </div>
  )
}