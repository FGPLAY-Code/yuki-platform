import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  Calculator,
  CircleDollarSign,
  Percent,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { PageHeader } from '@/components/shared/page-header'
import { StatCard } from '@/components/shared/stat-card'
import { EmptyState } from '@/components/shared/empty-state'
import { Badge } from '@/components/ui/badge'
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
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { formatNumber, formatQuota } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { BackendMarginModel } from '@/types/backend'

const PERIODS = [7, 30, 90] as const

export function AdminMarginPage() {
  const { t } = useTranslation('admin')
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30)

  const marginQuery = useQuery({
    queryKey: ['admin', 'margin', days],
    queryFn: () => endpoints.adminMargin(days),
    staleTime: 30_000,
    refetchInterval: 60_000,
  })

  if (marginQuery.isLoading) {
    return (
      <>
        <PageHeader
          eyebrow={t('margin.eyebrow')}
          title={t('margin.title')}
          description={t('margin.loading')}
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
  if (marginQuery.isError || !marginQuery.data) {
    return (
      <>
        <PageHeader
          eyebrow={t('margin.eyebrow')}
          title={t('margin.title')}
          description={t('margin.loadError')}
        />
        <Card className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <p className="text-[13px] text-fg-secondary">
            {errorMessage(marginQuery.error)}
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void marginQuery.refetch()}
          >
            {t('margin.retry')}
          </Button>
        </Card>
      </>
    )
  }

  const data = marginQuery.data
  const loss = data.margin < 0

  return (
    <>
      <PageHeader
        eyebrow={t('margin.eyebrow')}
        title={t('margin.title')}
        description={t('margin.description', { days })}
        actions={
          <div className="flex items-center gap-0.5 rounded-control border border-border bg-bg-input p-0.5">
            {PERIODS.map((period) => (
              <button
                key={period}
                type="button"
                onClick={() => setDays(period)}
                className={cn(
                  'h-7 rounded-[4px] px-3 text-[12px] transition-colors',
                  days === period
                    ? 'bg-bg-elevated text-fg shadow-[0_1px_2px_rgba(0,0,0,0.25)]'
                    : 'text-fg-tertiary hover:text-fg-secondary',
                )}
              >
                {t('margin.period', { days: period })}
              </button>
            ))}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t('margin.stats.revenue')}
          value={formatQuota(data.revenue)}
          hint={t('margin.stats.revenueHint', {
            count: formatNumber(data.pricedRequests),
          })}
          icon={CircleDollarSign}
        />
        <StatCard
          label={t('margin.stats.cost')}
          value={formatQuota(data.cost)}
          hint={t('margin.stats.costHint')}
          icon={Calculator}
        />
        <StatCard
          label={t('margin.stats.margin')}
          value={formatQuota(data.margin)}
          hint={
            loss
              ? t('margin.stats.marginLoss')
              : t('margin.stats.marginHint')
          }
          icon={loss ? TrendingDown : TrendingUp}
          trend={
            loss
              ? {
                  value: t('margin.stats.lossBadge'),
                  positive: false,
                  label: t('margin.stats.lossLabel'),
                }
              : undefined
          }
        />
        <StatCard
          label={t('margin.stats.rate')}
          value={
            data.revenue > 0 ? `${data.marginRate.toFixed(1)}%` : '—'
          }
          hint={t('margin.stats.rateHint')}
          icon={Percent}
        />
      </div>

      {data.unpricedRevenue > 0 && (
        <Card className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-warning/25 bg-warning-subtle/40 px-4 py-3">
          <Badge variant="warning" size="sm">
            {t('margin.unpriced.badge')}
          </Badge>
          <p className="text-[12px] text-fg-secondary">
            {t('margin.unpriced.description', {
              amount: formatQuota(data.unpricedRevenue),
              count: formatNumber(data.unpricedRequests),
            })}
          </p>
        </Card>
      )}

      <Card className="mt-4 overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t('margin.table.model')}</TableHead>
              <TableHead className="text-right">{t('margin.table.requests')}</TableHead>
              <TableHead className="text-right">{t('margin.table.revenue')}</TableHead>
              <TableHead className="text-right">{t('margin.table.cost')}</TableHead>
              <TableHead className="text-right">{t('margin.table.margin')}</TableHead>
              <TableHead className="text-right">{t('margin.table.rate')}</TableHead>
              <TableHead>{t('margin.table.costConfig')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.models.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={7} className="p-0">
                  <EmptyState
                    icon={Calculator}
                    title={t('margin.empty.title')}
                    description={t('margin.empty.description')}
                  />
                </TableCell>
              </TableRow>
            )}
            {data.models.map((row) => (
              <MarginRow key={row.modelName} row={row} />
            ))}
          </TableBody>
        </Table>
      </Card>

      <Card className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
        <Badge variant="outline" size="sm">
          {t('margin.note.label')}
        </Badge>
        <p className="text-[12px] text-fg-tertiary">{t('margin.note.text')}</p>
      </Card>
    </>
  )
}

function MarginRow({ row }: { row: BackendMarginModel }) {
  const { t } = useTranslation('admin')
  const known = row.costConfigured

  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-2">
          <span className="text-[12.5px] font-medium text-fg">
            {row.modelName}
          </span>
          {row.unpricedRequests > 0 && (
            <span
              className="text-[10.5px] text-warning"
              title={t('margin.table.unpricedTitle', {
                count: row.unpricedRequests,
              })}
            >
              {t('margin.table.unpriced', { count: row.unpricedRequests })}
            </span>
          )}
        </div>
      </TableCell>
      <TableCell className="text-right font-mono text-[12px] tabular text-fg-secondary">
        {formatNumber(row.requests)}
      </TableCell>
      <TableCell className="text-right font-mono text-[12px] tabular text-fg">
        {formatQuota(row.revenue)}
      </TableCell>
      <TableCell className="text-right font-mono text-[12px] tabular text-fg-secondary">
        {known ? formatQuota(row.cost) : '—'}
      </TableCell>
      <TableCell
        className={cn(
          'text-right font-mono text-[12px] tabular',
          !known
            ? 'text-fg-tertiary'
            : row.margin < 0
              ? 'text-danger'
              : 'text-fg',
        )}
      >
        {known ? formatQuota(row.margin) : '—'}
      </TableCell>
      <TableCell className="text-right font-mono text-[12px] tabular">
        {known && row.revenue > 0 ? (
          <span
            className={cn(
              row.marginRate < 0
                ? 'text-danger'
                : row.marginRate < 20
                  ? 'text-warning'
                  : 'text-success',
            )}
          >
            {row.marginRate.toFixed(1)}%
          </span>
        ) : (
          <span className="text-fg-tertiary">—</span>
        )}
      </TableCell>
      <TableCell>
        {known ? (
          <Badge variant="success" size="sm">
            {t('margin.table.configured')}
          </Badge>
        ) : (
          <Badge variant="warning" size="sm">
            {t('margin.table.unconfigured')}
          </Badge>
        )}
      </TableCell>
    </TableRow>
  )
}