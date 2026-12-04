import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Search } from 'lucide-react'
import type { LogStatus } from '@/types/api'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { toAuditLog, toUsageLog } from '@/lib/adapters'
import { modelMeta } from '@/lib/model-meta'
import {
  formatCompact,
  formatDateTime,
  formatFullDateTime,
  formatQuota,
} from '@/lib/format'
import { downloadCSV } from '@/lib/utils'
import { PageHeader } from '@/components/shared/page-header'
import { ModelBadge } from '@/components/shared/model-badge'
import { LogStatusBadge } from '@/components/shared/status-dot'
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

export function AdminLogsPage() {
  const [tab, setTab] = useState('flow')
  const [flowSearch, setFlowSearch] = useState('')
  const [flowStatus, setFlowStatus] = useState<'all' | LogStatus>('all')
  const [flowModel, setFlowModel] = useState('all')
  const [flowPage, setFlowPage] = useState(1)
  const [auditSearch, setAuditSearch] = useState('')
  const [auditPage, setAuditPage] = useState(1)

  const flowQuery = useQuery({
    queryKey: [
      'admin',
      'logs',
      flowPage,
      flowSearch,
      flowStatus,
      flowModel,
    ],
    queryFn: () =>
      endpoints.adminLogs({
        page: flowPage,
        pageSize: PAGE_SIZE,
        type: 2,
        requestId: flowSearch.trim() || undefined,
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
    queryKey: ['admin', 'audit', auditPage],
    queryFn: () =>
      endpoints.adminAuditLogs({ page: auditPage, pageSize: PAGE_SIZE }),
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
  const auditRows = auditSearch.trim()
    ? auditAll.filter((row) => {
        const query = auditSearch.trim().toLowerCase()
        return (
          row.actor.toLowerCase().includes(query) ||
          row.action.toLowerCase().includes(query) ||
          row.target.toLowerCase().includes(query)
        )
      })
    : auditAll
  const modelOptions = (pricingQuery.data?.items ?? []).map((item) => ({
    id: item.modelName,
    name: modelMeta(item.modelName).displayName,
  }))

  function exportCurrent() {
    if (tab === 'flow') {
      downloadCSV('yuki-platform-logs.csv', [
        ['时间', '请求ID', '模型', '密钥', '消费USD', '渠道', '状态', '延迟ms'],
        ...flowRows.map((log) => [
          log.createdAt,
          log.requestId,
          log.model,
          log.keyName,
          (log.quota / 500_000).toFixed(4),
          log.channel,
          log.status,
          log.latencyMs,
        ]),
      ])
    } else {
      downloadCSV('yuki-audit-logs.csv', [
        ['时间', '操作人', '操作', '对象', '详情', 'IP'],
        ...auditRows.map((row) => [
          row.createdAt,
          row.actor,
          row.action,
          row.target,
          row.detail,
          row.ip,
        ]),
      ])
    }
    toast.success('日志已导出')
  }

  return (
    <>
      <PageHeader
        eyebrow="管理 · 日志"
        title="平台流水"
        description="全平台调用流水与管理员审计日志。审计记录不可删除，保留 180 天。"
        actions={
          <Button variant="secondary" onClick={exportCurrent}>
            <Download />
            导出 CSV
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="flow">调用流水</TabsTrigger>
          <TabsTrigger value="audit">审计日志</TabsTrigger>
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
                  }}
                  placeholder="搜索请求 ID"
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
                  <SelectItem value="all">全部模型</SelectItem>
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
                  <SelectItem value="all">全部状态</SelectItem>
                  <SelectItem value="success">成功</SelectItem>
                  <SelectItem value="error">失败</SelectItem>
                </SelectContent>
              </Select>
              <Badge variant="outline" size="sm" className="ml-auto">
                最近 {flowTotal} 条
              </Badge>
            </div>

            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>时间</TableHead>
                  <TableHead>请求 ID</TableHead>
                  <TableHead>模型</TableHead>
                  <TableHead>密钥</TableHead>
                  <TableHead>Tokens</TableHead>
                  <TableHead>消费</TableHead>
                  <TableHead>渠道</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead className="text-right">延迟</TableHead>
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
                        ? '正在加载流水…'
                        : flowQuery.isError
                          ? errorMessage(flowQuery.error)
                          : '没有匹配的流水'}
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
                      <LogStatusBadge status={log.status} />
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
                共 {flowTotal} 条 · 第 {flowPage} / {flowPages} 页
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7"
                  disabled={flowPage <= 1}
                  onClick={() => setFlowPage((value) => Math.max(1, value - 1))}
                >
                  上一页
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
                  下一页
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
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="搜索操作人 / 操作 / 对象"
                  className="h-8 w-[260px] pl-8 text-[12.5px]"
                />
              </div>
              <Badge variant="outline" size="sm" className="ml-auto">
                {auditTotal} 条记录
              </Badge>
            </div>

            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>时间</TableHead>
                  <TableHead>操作人</TableHead>
                  <TableHead>操作</TableHead>
                  <TableHead>对象</TableHead>
                  <TableHead>详情</TableHead>
                  <TableHead className="text-right">来源 IP</TableHead>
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
                        ? '正在加载审计日志…'
                        : auditQuery.isError
                          ? errorMessage(auditQuery.error)
                          : '没有匹配的审计记录'}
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
                        {row.action}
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
                共 {auditTotal} 条 · 第 {auditPage} / {auditPages} 页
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
                  上一页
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
                  下一页
                </Button>
              </div>
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </>
  )
}