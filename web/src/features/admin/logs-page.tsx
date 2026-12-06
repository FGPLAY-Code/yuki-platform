import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { Download, Search } from 'lucide-react'
import type { LogStatus } from '@/types/api'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { toAuditLog, toUsageLog } from '@/lib/adapters'
import { modelMeta } from '@/lib/model-meta'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import {
  formatCompact,
  formatDateTime,
  formatFullDateTime,
  formatQuota,
  quotaToUSD,
} from '@/lib/format'
import { downloadCSV } from '@/lib/utils'
import { PageHeader } from '@/components/shared/page-header'
import { ModelBadge } from '@/components/shared/model-badge'
import { StatusDot, logMap } from '@/components/shared/status-dot'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs'
import { toast } from 'sonner'

const PAGE_SIZE = 20

// 后端审计 action 为中文原文，这里按原文映射到 i18n key；未知 action 原样展示。
const auditActionKeys: Record<string, string> = {
  '\u521b\u5efa\u6e20\u9053': 'logs.auditActions.createChannel',
  '\u66f4\u65b0\u6e20\u9053': 'logs.auditActions.updateChannel',
  '\u5220\u9664\u6e20\u9053': 'logs.auditActions.deleteChannel',
  '\u542f\u7528\u6e20\u9053': 'logs.auditActions.enableChannel',
  '\u505c\u7528\u6e20\u9053': 'logs.auditActions.disableChannel',
  '\u66f4\u65b0\u7ad9\u70b9\u8bbe\u7f6e': 'logs.auditActions.updateSettings',
  '\u751f\u6210\u5151\u6362\u7801': 'logs.auditActions.generateRedemptions',
  '\u4f5c\u5e9f\u5151\u6362\u7801\u6279\u6b21': 'logs.auditActions.voidBatch',
  '\u4f5c\u5e9f\u5151\u6362\u7801': 'logs.auditActions.voidRedemption',
  '\u8c03\u6574\u7528\u6237': 'logs.auditActions.adjustUser',
  '\u5220\u9664\u7528\u6237': 'logs.auditActions.deleteUser',
  '\u66f4\u65b0\u6a21\u578b\u8ba1\u4ef7': 'logs.auditActions.updatePricing',
  '\u5220\u9664\u6a21\u578b\u8ba1\u4ef7': 'logs.auditActions.deletePricing',
}

export function AdminLogsPage() {
  const { t } = useTranslation('admin')
  const [tab, setTab] = useState('flow')
  const [flowSearch, setFlowSearch] = useState('')
  const [flowStatus, setFlowStatus] = useState<'all' | LogStatus>('all')
  const [flowModel, setFlowModel] = useState('all')
  const [flowPage, setFlowPage] = useState(1)
  const [auditSearch, setAuditSearch] = useState('')
  const [auditPage, setAuditPage] = useState(1)
  const debouncedFlowSearch = useDebouncedValue(flowSearch)
  const debouncedAuditSearch = useDebouncedValue(auditSearch)

  const flowQuery = useQuery({
    queryKey: [
      'admin',
      'logs',
      flowPage,
      debouncedFlowSearch,
      flowStatus,
      flowModel,
    ],
    queryFn: () =>
      endpoints.adminLogs({
        page: flowPage,
        pageSize: PAGE_SIZE,
        type: 2,
        requestId: debouncedFlowSearch.trim() || undefined,
        model: flowModel === 'all' ? undefined : flowModel,
        status:
          flowStatus === 'all'
            ? undefined
            : flowStatus === 'success'
              ? 1
              : 2,
      }),
  })
  const auditQuery = useQuery({
    queryKey: ['admin', 'audit', auditPage, debouncedAuditSearch],
    queryFn: () =>
      endpoints.adminAuditLogs({
        page: auditPage,
        pageSize: PAGE_SIZE,
        q: debouncedAuditSearch.trim() || undefined,
      }),
  })
  const pricingQuery = useQuery({
    queryKey: ['admin', 'pricing'],
    queryFn: endpoints.adminPricing,
    staleTime: 60_000,
  })

  const flowRows = (flowQuery.data?.items ?? []).map(toUsageLog)
  const flowTotal = flowQuery.data?.total ?? 0
  const flowPages = Math.max(1, Math.ceil(flowTotal / PAGE_SIZE))
  const auditAll = (auditQuery.data?.items ?? []).map(toAuditLog)
  const auditTotal = auditQuery.data?.total ?? 0
  const auditPages = Math.max(1, Math.ceil(auditTotal / PAGE_SIZE))
  const auditRows = auditAll
  const modelOptions = (pricingQuery.data?.items ?? []).map((item) => ({
    id: item.modelName,
    name: modelMeta(item.modelName).displayName,
  }))

  function auditActionLabel(action: string) {
    const key = auditActionKeys[action]
    return key ? t(key) : action
  }

  async function exportCurrent() {
    // 导出当前筛选下的全部匹配记录（分页拉取，最多 1000 条），而不是只导出当前页。
    const EXPORT_PAGE_SIZE = 100
    const EXPORT_MAX_ROWS = 1000
    const truncatedAt = (count: number, total: number) =>
      count >= EXPORT_MAX_ROWS && total > count
    try {
      if (tab === 'flow') {
        const collected: ReturnType<typeof toUsageLog>[] = []
        let page = 1
        let total = 0
        for (;;) {
          const result = await endpoints.adminLogs({
            page,
            pageSize: EXPORT_PAGE_SIZE,
            type: 2,
            requestId: debouncedFlowSearch.trim() || undefined,
            model: flowModel === 'all' ? undefined : flowModel,
            status:
              flowStatus === 'all'
                ? undefined
                : flowStatus === 'success'
                  ? 1
                  : 2,
          })
          total = result.total
          collected.push(...result.items.map(toUsageLog))
          if (
            result.items.length < EXPORT_PAGE_SIZE ||
            collected.length >= total ||
            collected.length >= EXPORT_MAX_ROWS
          ) {
            break
          }
          page += 1
        }
        downloadCSV('yuki-platform-logs.csv', [
          [
            t('logs.csv.flowTime'),
            t('logs.csv.requestId'),
            t('logs.csv.model'),
            t('logs.csv.key'),
            t('logs.csv.spendUsd'),
            t('logs.csv.channel'),
            t('logs.csv.status'),
            t('logs.csv.latencyMs'),
          ],
          ...collected.map((log) => [
            log.createdAt,
            log.requestId,
            log.model,
            log.keyName,
            quotaToUSD(log.quota).toFixed(4),
            log.channel,
            log.status,
            log.latencyMs,
          ]),
        ])
        if (truncatedAt(collected.length, total)) {
          toast.info(t('logs.exportTruncated', { count: EXPORT_MAX_ROWS }))
        }
      } else {
        const collected: ReturnType<typeof toAuditLog>[] = []
        let page = 1
        let total = 0
        for (;;) {
          const result = await endpoints.adminAuditLogs({
            page,
            pageSize: EXPORT_PAGE_SIZE,
            q: debouncedAuditSearch.trim() || undefined,
          })
          total = result.total
          collected.push(...result.items.map(toAuditLog))
          if (
            result.items.length < EXPORT_PAGE_SIZE ||
            collected.length >= total ||
            collected.length >= EXPORT_MAX_ROWS
          ) {
            break
          }
          page += 1
        }
        downloadCSV('yuki-audit-logs.csv', [
          [
            t('logs.csv.auditTime'),
            t('logs.csv.actor'),
            t('logs.csv.action'),
            t('logs.csv.target'),
            t('logs.csv.detail'),
            t('logs.csv.ip'),
          ],
          ...collected.map((row) => [
            row.createdAt,
            row.actor,
            row.action,
            row.target,
            row.detail,
            row.ip,
          ]),
        ])
        if (truncatedAt(collected.length, total)) {
          toast.info(t('logs.exportTruncated', { count: EXPORT_MAX_ROWS }))
        }
      }
      toast.success(t('logs.exported'))
    } catch (exportError) {
      toast.error(errorMessage(exportError))
    }
  }

  return (
    <>
      <PageHeader
        eyebrow={t('logs.eyebrow')}
        title={t('logs.title')}
        description={t('logs.description')}
        actions={
          <Button variant="secondary" onClick={() => void exportCurrent()}>
            <Download />
            {t('logs.export')}
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="flow">{t('logs.tabs.flow')}</TabsTrigger>
          <TabsTrigger value="audit">{t('logs.tabs.audit')}</TabsTrigger>
        </TabsList>

        <TabsContent value="flow">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-tertiary" />
                <Input
                  value={flowSearch}
                  onChange={(e) => {
                    setFlowSearch(e.target.value)
                    setFlowPage(1)
                    setFlowPage(1)
                  }}
                  placeholder={t('logs.flow.searchPlaceholder')}
                  className="h-8 w-[230px] pl-8 text-[12.5px]"
                />
              </div>
              <Select
                value={flowModel}
                onValueChange={(value) => {
                  setFlowModel(value)
                  setFlowPage(1)
                }}
              >
                <SelectTrigger className="h-8 w-[160px] text-[12.5px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('logs.flow.allModels')}</SelectItem>
                  {modelOptions.map((model) => (
                    <SelectItem key={model.id} value={model.id}>
                      {model.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={flowStatus}
                onValueChange={(v) => {
                  setFlowStatus(v as 'all' | LogStatus)
                  setFlowPage(1)
                }}
              >
                <SelectTrigger className="h-8 w-[126px] text-[12.5px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('logs.flow.allStatuses')}</SelectItem>
                  <SelectItem value="success">{t('logs.flow.statusSuccess')}</SelectItem>
                  <SelectItem value="error">{t('logs.flow.statusError')}</SelectItem>
                </SelectContent>
              </Select>
              <Badge variant="outline" size="sm" className="ml-auto">
                {t('logs.flow.recent', { count: flowTotal })}
              </Badge>
            </div>

            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t('logs.table.time')}</TableHead>
                  <TableHead>{t('logs.table.requestId')}</TableHead>
                  <TableHead>{t('logs.table.model')}</TableHead>
                  <TableHead>{t('logs.table.key')}</TableHead>
                  <TableHead>{t('logs.table.tokens')}</TableHead>
                  <TableHead>{t('logs.table.spend')}</TableHead>
                  <TableHead>{t('logs.table.channel')}</TableHead>
                  <TableHead>{t('logs.table.status')}</TableHead>
                  <TableHead className="text-right">{t('logs.table.latency')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {flowRows.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={9}
                      className="py-14 text-center text-[12.5px] text-fg-tertiary"
                    >
                      {flowQuery.isLoading
                        ? t('logs.flow.loading')
                        : flowQuery.isError
                          ? errorMessage(flowQuery.error)
                          : t('logs.flow.empty')}
                    </TableCell>
                  </TableRow>
                )}
                {flowRows.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="font-mono text-[11px] tabular text-fg-tertiary">
                      {formatDateTime(log.createdAt)}
                    </TableCell>
                    <TableCell className="font-mono text-[11px] text-fg-secondary">
                      {log.requestId}
                    </TableCell>
                    <TableCell>
                      <ModelBadge name={log.model} />
                    </TableCell>
                    <TableCell className="text-[12px]">{log.keyName}</TableCell>
                    <TableCell className="font-mono text-[11px] tabular">
                      {formatCompact(log.promptTokens)}
                      <span className="mx-1 text-fg-tertiary">/</span>
                      {formatCompact(log.completionTokens)}
                    </TableCell>
                    <TableCell className="font-mono text-[12px] tabular text-fg">
                      {formatQuota(log.quota)}
                    </TableCell>
                    <TableCell className="text-[11.5px]">{log.channel}</TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] text-fg-secondary">
                        <StatusDot tone={logMap[log.status].tone} />
                        {t(`logs.status.${log.status}`)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right font-mono text-[11px] tabular">
                      {log.latencyMs}ms
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between border-t border-border/60 px-4 py-2.5">
              <span className="text-[11px] text-fg-tertiary">
                {t('logs.flow.totalPages', {
                  total: flowTotal,
                  page: flowPage,
                  pages: flowPages,
                })}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7"
                  disabled={flowPage <= 1}
                  onClick={() => setFlowPage((value) => Math.max(1, value - 1))}
                >
                  {t('logs.pagination.prev')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7"
                  disabled={flowPage >= flowPages}
                  onClick={() =>
                    setFlowPage((value) => Math.min(flowPages, value + 1))
                  }
                >
                  {t('logs.pagination.next')}
                </Button>
              </div>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="audit">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-tertiary" />
                <Input
                  value={auditSearch}
                  onChange={(e) => {
                    setAuditSearch(e.target.value)
                    setAuditPage(1)
                  }}
                  placeholder={t('logs.audit.searchPlaceholder')}
                  className="h-8 w-[260px] pl-8 text-[12.5px]"
                />
              </div>
              <Badge variant="outline" size="sm" className="ml-auto">
                {t('logs.audit.total', { count: auditTotal })}
              </Badge>
            </div>

            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t('logs.auditTable.time')}</TableHead>
                  <TableHead>{t('logs.auditTable.actor')}</TableHead>
                  <TableHead>{t('logs.auditTable.action')}</TableHead>
                  <TableHead>{t('logs.auditTable.target')}</TableHead>
                  <TableHead>{t('logs.auditTable.detail')}</TableHead>
                  <TableHead className="text-right">{t('logs.auditTable.ip')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auditRows.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={6}
                      className="py-14 text-center text-[12.5px] text-fg-tertiary"
                    >
                      {auditQuery.isLoading
                        ? t('logs.audit.loading')
                        : auditQuery.isError
                          ? errorMessage(auditQuery.error)
                          : t('logs.audit.empty')}
                    </TableCell>
                  </TableRow>
                )}
                {auditRows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-mono text-[11px] tabular text-fg-tertiary">
                      {formatFullDateTime(row.createdAt)}
                    </TableCell>
                    <TableCell className="text-[12px] text-fg-secondary">
                      {row.actor}
                    </TableCell>
                    <TableCell>
                      <Badge variant="primary" size="sm">
                        {auditActionLabel(row.action)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-[12px]">{row.target}</TableCell>
                    <TableCell className="max-w-[320px] truncate text-[11.5px] text-fg-tertiary">
                      {row.detail}
                    </TableCell>
                    <TableCell className="text-right font-mono text-[11px] text-fg-tertiary">
                      {row.ip}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between border-t border-border/60 px-4 py-2.5">
              <span className="text-[11px] text-fg-tertiary">
                {t('logs.audit.totalPages', {
                  total: auditTotal,
                  page: auditPage,
                  pages: auditPages,
                })}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7"
                  disabled={auditPage <= 1}
                  onClick={() =>
                    setAuditPage((value) => Math.max(1, value - 1))
                  }
                >
                  {t('logs.pagination.prev')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7"
                  disabled={auditPage >= auditPages}
                  onClick={() =>
                    setAuditPage((value) => Math.min(auditPages, value + 1))
                  }
                >
                  {t('logs.pagination.next')}
                </Button>
              </div>
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </>
  )
}