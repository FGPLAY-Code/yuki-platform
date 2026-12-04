import { useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  ArrowUpRight,
  CircleDollarSign,
  Network,
  RefreshCw,
  TriangleAlert,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { PageHeader } from '@/components/shared/page-header'
import { StatCard } from '@/components/shared/stat-card'
import { SectionCard } from '@/components/shared/section-card'
import { ChartTooltip } from '@/components/shared/chart-tooltip'
import { Avatar } from '@/components/shared/avatar'
import { StatusDot, healthMap } from '@/components/shared/status-dot'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { palette } from '@/lib/palette'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { toChannel, toUser } from '@/lib/adapters'
import {
  formatCompact,
  formatNumber,
  formatQuota,
  formatRelative,
} from '@/lib/format'

export function AdminOverviewPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const statsQuery = useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: endpoints.adminStats,
    staleTime: 30_000,
  })
  const channelsQuery = useQuery({
    queryKey: ['admin', 'channels'],
    queryFn: endpoints.adminChannels,
    staleTime: 30_000,
  })
  const usersQuery = useQuery({
    queryKey: ['admin', 'users', 'recent'],
    queryFn: () => endpoints.adminUsers({ page: 1, pageSize: 5 }),
  })

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['admin'] })
    toast.success('数据已刷新')
  }

  if (statsQuery.isLoading || channelsQuery.isLoading) {
    return (
      <>
        <PageHeader
          eyebrow="管理 · 平台"
          title="平台总览"
          description="正在加载平台指标…"
        />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <Card key={index} className="h-[148px] animate-pulse bg-bg-card/60" />
          ))}
        </div>
        <Card className="mt-4 h-[320px] animate-pulse bg-bg-card/60" />
      </>
    )
  }
  if (statsQuery.isError || !statsQuery.data) {
    return (
      <>
        <PageHeader
          eyebrow="管理 · 平台"
          title="平台总览"
          description="无法加载平台指标"
        />
        <Card className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <p className="text-[13px] text-fg-secondary">
            {errorMessage(statsQuery.error)}
          </p>
          <Button size="sm" variant="secondary" onClick={refresh}>
            重试
          </Button>
        </Card>
      </>
    )
  }

  const stats = statsQuery.data
  const channels = (channelsQuery.data?.items ?? []).map(toChannel)
  const recentUsers = (usersQuery.data?.items ?? []).map(toUser)
  const alerts = stats.alerts ?? []
  const unhealthy = stats.channels - stats.healthyChannels

  return (
    <>
      <PageHeader
        eyebrow="管理 · 平台"
        title="平台总览"
        description="全平台消费、请求、用户与渠道健康的实时快照。"
        actions={
          <Button variant="secondary" onClick={refresh}>
            <RefreshCw />
            刷新
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="今日消费"
          value={formatQuota(stats.todaySpend)}
          hint="已结算 · 对账正常"
          icon={CircleDollarSign}
        />
        <StatCard
          label="今日请求"
          value={formatNumber(stats.todayRequests)}
          hint={`活跃用户 ${formatNumber(stats.activeUsers)} 人`}
          icon={Activity}
        />
        <StatCard
          label="活跃用户"
          value={formatNumber(stats.activeUsers)}
          hint="7 日内有请求的用户"
          icon={Users}
        />
        <StatCard
          label="渠道可用"
          value={`${stats.healthyChannels} / ${stats.channels}`}
          hint={
            unhealthy > 0
              ? `${unhealthy} 个渠道异常，已自动摘除`
              : '全部渠道运行正常'
          }
          icon={Network}
          trend={
            unhealthy > 0
              ? { value: `${unhealthy} 个异常`, positive: false, label: '需处理' }
              : undefined
          }
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <SectionCard
          className="xl:col-span-2"
          title="平台请求趋势"
          description="近 30 天 · 全渠道聚合"
          action={
            <span className="flex items-center gap-1.5 text-[11px] text-fg-tertiary">
              <span className="size-1.5 rounded-full bg-info" />
              请求量
            </span>
          }
        >
          <div className="h-[236px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={stats.trend}
                margin={{ top: 8, right: 4, left: -8, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="requests-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={palette.info} stopOpacity={0.22} />
                    <stop offset="100%" stopColor={palette.info} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: palette.fgTertiary, fontSize: 10.5 }}
                  interval={4}
                  dy={6}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: palette.fgTertiary, fontSize: 10.5 }}
                  tickFormatter={(value: number) => formatCompact(value)}
                  width={48}
                />
                <Tooltip
                  cursor={{
                    stroke: 'rgba(156,200,245,0.35)',
                    strokeDasharray: '3 3',
                  }}
                  content={<ChartTooltip format={(value) => formatNumber(value)} />}
                />
                <Area
                  type="monotone"
                  dataKey="requests"
                  name="请求量"
                  stroke={palette.info}
                  strokeWidth={2}
                  fill="url(#requests-fill)"
                  isAnimationActive={false}
                  activeDot={{
                    r: 3.5,
                    fill: palette.info,
                    stroke: palette.bgBase,
                    strokeWidth: 2,
                  }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>

        <SectionCard
          title="渠道健康墙"
          description="探活与真实请求综合判定"
          action={
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11.5px]"
              onClick={() => navigate('/admin/channels')}
            >
              管理
              <ArrowUpRight className="size-3" />
            </Button>
          }
        >
          {channels.length === 0 ? (
            <div className="py-14 text-center text-[12px] text-fg-tertiary">
              还没有配置渠道
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {channels.map((channel) => {
                const health = healthMap[channel.health]
                return (
                  <button
                    key={channel.id}
                    type="button"
                    onClick={() => navigate('/admin/channels')}
                    className={cn(
                      'rounded-control border border-border/70 bg-bg-input/40 p-2.5 text-left transition-colors hover:border-border-strong',
                      channel.health === 'down' && 'border-danger/25',
                    )}
                  >
                    <div className="flex items-center gap-1.5">
                      <StatusDot tone={health.tone} />
                      <span className="truncate text-[11.5px] font-medium text-fg">
                        {channel.name}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[10.5px] tabular text-fg-tertiary">
                      <span>{health.label}</span>
                      <span>
                        {channel.latencyMs ? `${channel.latencyMs}ms` : '—'}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </SectionCard>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="overflow-hidden xl:col-span-2">
          <div className="flex items-center justify-between px-5 pb-2 pt-5">
            <div>
              <h3 className="text-[15px] font-semibold text-fg">异常告警</h3>
              <p className="mt-0.5 text-[12.5px] text-fg-secondary">
                来自渠道探活与额度监控
              </p>
            </div>
            <Badge variant="warning" size="sm">
              {alerts.filter((alert) => alert.level !== 'info').length} 条待处理
            </Badge>
          </div>
          <div className="divide-subtle px-2 pb-2">
            {alerts.length === 0 && (
              <div className="px-4 py-12 text-center text-[12px] text-fg-tertiary">
                暂无异常告警
              </div>
            )}
            {alerts.map((alert, index) => (
              <div
                key={`${alert.title}-${index}`}
                className="flex gap-3 rounded-control px-3 py-2.5 transition-colors hover:bg-white/[0.025]"
              >
                <span
                  className={cn(
                    'mt-0.5 grid size-6 shrink-0 place-items-center rounded-full',
                    alert.level === 'danger' && 'bg-danger-subtle text-danger',
                    alert.level === 'warning' && 'bg-warning-subtle text-warning',
                    alert.level === 'info' && 'bg-info-subtle text-info',
                  )}
                >
                  <TriangleAlert className="size-3" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[12.5px] font-medium text-fg">
                      {alert.title}
                    </span>
                    <span className="shrink-0 font-mono text-[10.5px] text-fg-tertiary">
                      {alert.time}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11.5px] text-fg-tertiary">
                    {alert.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <SectionCard
          title="最近注册"
          description="新用户与注册来源"
          action={
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11.5px]"
              onClick={() => navigate('/admin/users')}
            >
              全部
              <ArrowUpRight className="size-3" />
            </Button>
          }
        >
          <div className="space-y-3">
            {recentUsers.length === 0 && (
              <div className="py-8 text-center text-[12px] text-fg-tertiary">
                暂无注册用户
              </div>
            )}
            {recentUsers.map((user) => (
              <div key={user.id} className="flex items-center gap-2.5">
                <Avatar name={user.username} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] text-fg">
                    {user.username}
                  </div>
                  <div className="truncate text-[11px] text-fg-tertiary">
                    {user.email || '—'}
                  </div>
                </div>
                <span className="shrink-0 text-[10.5px] text-fg-tertiary">
                  {formatRelative(user.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>
    </>
  )
}