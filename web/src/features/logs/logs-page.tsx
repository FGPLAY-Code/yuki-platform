import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  FileSearch,
  RotateCcw,
  Search,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import type { LogStatus, UsageLog } from '@/types/api'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { toUsageLog } from '@/lib/adapters'
import { modelMeta } from '@/lib/model-meta'
import { downloadCSV } from '@/lib/utils'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import {
  formatCompact,
  formatFullDateTime,
  formatQuota,
  quotaToUSD,
} from '@/lib/format'
import { PageHeader } from '@/components/shared/page-header'
import { CopyButton } from '@/components/shared/copy-button'
import { ModelBadge } from '@/components/shared/model-badge'
import { logMap, StatusDot } from '@/components/shared/status-dot'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 15

export function LogsPage() {
  const { t, i18n } = useTranslation('user')
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search)
  const [model, setModel] = useState('all')
  const [status, setStatus] = useState<'all' | LogStatus>('all')
  const [page, setPage] = useState(1)
  const [active, setActive] = useState<UsageLog | null>(null)

  const logsQuery = useQuery({
    queryKey: ['logs', page, model, status, debouncedSearch],
    queryFn: () =>
      endpoints.logs({
        page,
        pageSize: PAGE_SIZE,
        model: model === 'all' ? undefined : model,
        status:
          status === 'all' ? undefined : status === 'success' ? 1 : 2,
        requestId: debouncedSearch.trim() || undefined,
      }),
  })
  const pricingQuery = useQuery({
    queryKey: ['pricing', 'public'],
    queryFn: endpoints.publicPricing,
    staleTime: 120_000,
  })

  const rows = (logsQuery.data?.items ?? []).map(toUsageLog)
  const total = logsQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const modelOptions = (pricingQuery.data?.items ?? []).map((item) => ({
    id: item.modelName,
    name: modelMeta(item.modelName).displayName,
  }))

  function reset() {
    setSearch('')
    setModel('all')
    setStatus('all')
    setPage(1)
  }

  function exportCSV() {
    downloadCSV(
      'yuki-usage-logs.csv',
      [
        [
          t('logs.csv.time'),
          t('logs.csv.requestId'),
          t('logs.csv.model'),
          t('logs.csv.tokensInput'),
          t('logs.csv.tokensOutput'),
          t('logs.csv.spendUsd'),
          t('logs.csv.channel'),
          t('logs.csv.key'),
          t('logs.csv.status'),
          t('logs.csv.latencyMs'),
        ],
        ...rows.map((log) => [
          log.createdAt,
          log.requestId,
          log.model,
          log.promptTokens,
          log.completionTokens,
          quotaToUSD(log.quota).toFixed(4),
          log.channel,
          log.keyName,
          log.status,
          log.latencyMs,
        ]),
      ],
    )
  }

  return (
    <>
      <PageHeader
        title={t('logs.title')}
        description={t('logs.description')}
        actions={
          <Button variant="secondary" onClick={exportCSV} disabled={rows.length === 0}>
            <FileSearch />
            {t('logs.export')}
          </Button>
        }
      />

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-tertiary" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
                setPage(1)
              }}
              placeholder={t('logs.filters.searchPlaceholder')}
              className="h-8 w-[240px] pl-8 text-[12.5px]"
            />
          </div>

          <Select
            value={model}
            onValueChange={(v) => {
              setModel(v)
              setPage(1)
            }}
          >
            <SelectTrigger className="h-8 w-[168px] text-[12.5px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('logs.filters.allModels')}</SelectItem>
              {modelOptions.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v as 'all' | LogStatus)
              setPage(1)
            }}
          >
            <SelectTrigger className="h-8 w-[132px] text-[12.5px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('logs.filters.allStatus')}</SelectItem>
              <SelectItem value="success">
                {t('status.log.success')}
              </SelectItem>
              <SelectItem value="error">{t('status.log.error')}</SelectItem>
            </SelectContent>
          </Select>

          <Button variant="ghost" size="sm" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {t('logs.filters.reset')}
          </Button>

          <div className="ml-auto flex items-center gap-2">
            <Badge variant="outline" size="sm">
              {t('logs.filters.total', { count: total })}
            </Badge>
          </div>
        </div>

        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t('logs.table.time')}</TableHead>
              <TableHead>{t('logs.table.requestId')}</TableHead>
              <TableHead>{t('logs.table.model')}</TableHead>
              <TableHead>{t('logs.table.tokens')}</TableHead>
              <TableHead>{t('logs.table.spend')}</TableHead>
              <TableHead>{t('logs.table.channel')}</TableHead>
              <TableHead>{t('logs.table.status')}</TableHead>
              <TableHead className="text-right">
                {t('logs.table.latency')}
              </TableHead>
              <TableHead className="w-8" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((log) => (
              <TableRow
                key={log.id}
                className="group cursor-pointer"
                onClick={() => setActive(log)}
              >
                <TableCell className="font-mono text-[11.5px] tabular text-fg-tertiary">
                  {new Intl.DateTimeFormat(i18n.language, {
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  }).format(new Date(log.createdAt))}
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-1">
                    <code className="max-w-[128px] truncate font-mono text-[11px] text-fg-secondary">
                      {log.requestId}
                    </code>
                    <span onClick={(e) => e.stopPropagation()}>
                      <CopyButton value={log.requestId} label={t('logs.copyRequestId')} />
                    </span>
                  </span>
                </TableCell>
                <TableCell>
                  <ModelBadge name={log.model} />
                </TableCell>
                <TableCell className="font-mono text-[11.5px] tabular">
                  {formatCompact(log.promptTokens)}
                  <span className="mx-1 text-fg-tertiary">/</span>
                  {formatCompact(log.completionTokens)}
                </TableCell>
                <TableCell className="font-mono text-[12px] tabular text-fg">
                  {formatQuota(log.quota)}
                </TableCell>
                <TableCell className="text-[12px]">{log.channel}</TableCell>
                <TableCell>
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] text-fg-secondary">
                    <StatusDot tone={logMap[log.status].tone} />
                    {t(`status.log.${log.status}`)}
                  </span>
                </TableCell>
                <TableCell className="text-right font-mono text-[11.5px] tabular">
                  {log.latencyMs}ms
                </TableCell>
                <TableCell className="pr-3">
                  <ChevronRight className="size-3.5 text-fg-tertiary opacity-0 transition-opacity group-hover:opacity-100" />
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={9} className="py-16 text-center text-[13px] text-fg-tertiary">
                  {logsQuery.isLoading
                    ? t('logs.empty.loading')
                    : logsQuery.isError
                      ? errorMessage(logsQuery.error)
                      : t('logs.empty.none')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>

        <div className="flex items-center justify-between px-4 py-2.5">
          <span className="text-[11.5px] text-fg-tertiary">
            {total === 0
              ? t('logs.pagination.zero')
              : `${(currentPage - 1) * PAGE_SIZE + 1}–${Math.min(
                  currentPage * PAGE_SIZE,
                  total,
                )} / ${total}`}
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label={t('logs.pagination.prev')}
            >
              <ArrowLeft className="size-3.5" />
            </Button>
            <span className="px-1 font-mono text-[11.5px] tabular text-fg-secondary">
              {currentPage} / {pageCount}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={currentPage >= pageCount}
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              aria-label={t('logs.pagination.next')}
            >
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        </div>
      </Card>

      <LogDetailSheet log={active} onClose={() => setActive(null)} />
    </>
  )
}

function LogDetailSheet({
  log,
  onClose,
}: {
  log: UsageLog | null
  onClose: () => void
}) {
  const { t } = useTranslation('user')
  const open = log !== null
  const tone =
    log?.status === 'success'
      ? 'success'
      : log?.status === 'timeout'
        ? 'warning'
        : 'danger'

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent>
        {log && (
          <>
            <SheetHeader>
              <div className="flex items-center gap-2">
                <StatusDot tone={tone} className="size-2" />
                <SheetTitle>{t('logs.detail.title')}</SheetTitle>
                <span className="inline-flex items-center gap-1.5 text-[12.5px] text-fg-secondary">
                  <StatusDot tone={logMap[log.status].tone} />
                  {t(`status.log.${log.status}`)}
                </span>
              </div>
              <SheetDescription className="flex items-center gap-1 font-mono text-[11.5px]">
                {log.requestId}
                <CopyButton value={log.requestId} label={t('logs.copyRequestId')} />
              </SheetDescription>
            </SheetHeader>

            <SheetBody className="space-y-6">
              <div className="grid grid-cols-3 gap-2">
                <MiniStat label={t('logs.detail.spend')} value={formatQuota(log.quota)} />
                <MiniStat label={t('logs.detail.latency')} value={`${log.latencyMs}ms`} />
                <MiniStat
                  label={t('logs.detail.totalTokens')}
                  value={formatCompact(log.promptTokens + log.completionTokens)}
                />
              </div>

              <section>
                <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-fg-tertiary">
                  {t('logs.detail.callInfo')}
                </h4>
                <div className="divide-subtle overflow-hidden rounded-control border border-border bg-bg-card/60">
                  <DetailRow
                    label={t('logs.detail.time')}
                    value={formatFullDateTime(log.createdAt)}
                    mono
                  />
                  <DetailRow label={t('logs.detail.model')} value={log.model} mono />
                  <DetailRow label={t('logs.detail.channel')} value={log.channel} />
                  <DetailRow label={t('logs.detail.key')} value={log.keyName} />
                  <DetailRow label={t('logs.detail.ip')} value={log.ip} mono />
                  <DetailRow
                    label="Tokens"
                    value={t('logs.detail.tokensValue', {
                      input: log.promptTokens.toLocaleString(),
                      output: log.completionTokens.toLocaleString(),
                    })}
                    mono
                  />
                </div>
              </section>

              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-fg-tertiary">
                    {t('logs.detail.requestResponse')}
                  </h4>
                  <Badge variant="outline" size="sm">
                    {t('logs.detail.redacted')}
                  </Badge>
                </div>
                <div className="space-y-2">
                  <div className="rounded-control border border-border bg-bg-input p-3">
                    <div className="mb-1.5 text-[10.5px] text-fg-tertiary">REQUEST</div>
                    <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-fg-secondary">
{`{
  "model": "${log.model}",
  "messages": [
    { "role": "user", "content": "…" }
  ],
  "stream": true
}`}
                    </pre>
                  </div>
                  <div className="rounded-control border border-border bg-bg-input p-3">
                    <div className="mb-1.5 text-[10.5px] text-fg-tertiary">
                      RESPONSE ·{' '}
                      {log.status === 'success'
                        ? '200'
                        : log.status === 'timeout'
                          ? '504'
                          : '500'}
                    </div>
                    <pre className={cn(
                      'overflow-x-auto font-mono text-[11px] leading-relaxed',
                      log.status === 'success' ? 'text-fg-secondary' : 'text-fg-tertiary',
                    )}>
{log.status === 'success'
  ? `{
  "id": "${log.requestId}",
  "usage": {
    "prompt_tokens": ${log.promptTokens},
    "completion_tokens": ${log.completionTokens}
  }
}`
  : `{
  "error": {
    "code": "${log.status === 'timeout' ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR'}",
    "message": "…"
  }
}`}
                    </pre>
                  </div>
                </div>
              </section>
            </SheetBody>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-control border border-border/70 bg-bg-card/50 px-3 py-2.5">
      <div className="text-[10.5px] text-fg-tertiary">{label}</div>
      <div className="mt-1 font-mono text-[14px] tabular text-fg">{value}</div>
    </div>
  )
}

function DetailRow({
  label,
  value,
  mono,
}: {
  label: string
  value: string
  mono?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-3 py-2 text-[12px]">
      <span className="shrink-0 text-fg-tertiary">{label}</span>
      <span
        className={cn(
          'truncate text-right text-fg-secondary',
          mono && 'font-mono text-[11.5px] tabular',
        )}
      >
        {value}
      </span>
    </div>
  )
}