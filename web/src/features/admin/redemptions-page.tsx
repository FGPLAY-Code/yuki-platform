import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Copy,
  Download,
  Loader2,
  Ticket,
  TicketX,
  Wand2,
} from 'lucide-react'
import { toast } from 'sonner'
import type { RedemptionBatch } from '@/types/api'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { toBatch } from '@/lib/adapters'
import { formatDate, formatUSD } from '@/lib/format'
import { copyText, downloadCSV } from '@/lib/utils'
import { PageHeader } from '@/components/shared/page-header'
import { SectionCard } from '@/components/shared/section-card'
import { CopyButton } from '@/components/shared/copy-button'
import { EmptyState } from '@/components/shared/empty-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
import { Progress } from '@/components/ui/progress'

export function AdminRedemptionsPage() {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('10')
  const [count, setCount] = useState('50')
  const [expiryDays, setExpiryDays] = useState('90')
  const [note, setNote] = useState('')
  const [generated, setGenerated] = useState<string[] | null>(null)
  const [generatedBatchNo, setGeneratedBatchNo] = useState('')
  const [error, setError] = useState('')

  const batchesQuery = useQuery({
    queryKey: ['admin', 'redemptions'],
    queryFn: endpoints.adminRedemptionBatches,
  })
  const batches = (batchesQuery.data?.items ?? []).map(toBatch)

  const generateMutation = useMutation({
    mutationFn: (payload: {
      amountUsd: number
      count: number
      expiresInDays: number
      note: string
    }) => endpoints.adminGenerateRedemptions(payload),
    onSuccess: (batch) => {
      setGenerated(batch.codes)
      setGeneratedBatchNo(batch.batchNo)
      void queryClient.invalidateQueries({ queryKey: ['admin', 'redemptions'] })
      toast.success(`已生成 ${batch.count} 个兑换码`, {
        description: `批次 ${batch.batchNo} · 总面额 ${formatUSD(
          (batch.quota / 500_000) * batch.count,
        )}`,
      })
    },
    onError: (mutationError) => {
      const message = errorMessage(mutationError)
      setError(message)
      toast.error(message)
    },
  })

  const totalAmount = (Number(amount) || 0) * (Number(count) || 0)

  function generate() {
    const amountValue = Number(amount)
    const countValue = Math.floor(Number(count))
    const days = Math.floor(Number(expiryDays))
    if (!Number.isFinite(amountValue) || amountValue <= 0) {
      setError('面额必须大于 0')
      return
    }
    if (!Number.isFinite(countValue) || countValue < 1 || countValue > 500) {
      setError('生成数量需在 1–500 之间')
      return
    }
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      setError('有效期需在 1–3650 天之间')
      return
    }
    setError('')
    generateMutation.mutate({
      amountUsd: amountValue,
      count: countValue,
      expiresInDays: days,
      note: note.trim(),
    })
  }

  async function copyAll() {
    if (!generated) return
    const ok = await copyText(generated.join('\n'))
    toast[ok ? 'success' : 'error'](
      ok ? `已复制 ${generated.length} 个兑换码` : '复制失败',
    )
  }

  function exportCodes() {
    if (!generated) return
    downloadCSV(
      `yuki-redemption-${Date.now()}.csv`,
      [['code'], ...generated.map((code) => [code])],
    )
    toast.success('兑换码已导出为 CSV')
  }

  async function voidBatch(batch: RedemptionBatch) {
    try {
      const result = await endpoints.adminVoidBatch(batch.batchNo)
      await queryClient.invalidateQueries({ queryKey: ['admin', 'redemptions'] })
      toast.success(`批次 ${batch.batchNo} 已作废`, {
        description: `${result.voided} 张未使用兑换码已失效`,
      })
    } catch (voidError) {
      toast.error(errorMessage(voidError))
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="管理 · 兑换码"
        title="兑换码"
        description="批量生成充值兑换码。明文仅在生成时展示一次，请及时导出。"
        actions={
          <Badge variant="outline">
            {batches.filter((b) => b.status === 'active').length} 个有效批次
          </Badge>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-5">
        <SectionCard
          className="lg:col-span-2"
          title="批量生成"
          description="每个兑换码只能使用一次"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="redeem-amount">面额（USD）</Label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-fg-tertiary">
                    $
                  </span>
                  <Input
                    id="redeem-amount"
                    type="number"
                    min={0}
                    className="pl-7 font-mono tabular"
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.target.value)
                      setError('')
                    }}
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="redeem-count">数量</Label>
                <Input
                  id="redeem-count"
                  type="number"
                  min={1}
                  max={500}
                  className="mt-1.5 font-mono tabular"
                  value={count}
                  onChange={(e) => {
                    setCount(e.target.value)
                    setError('')
                  }}
                />
              </div>
            </div>

            <div>
              <Label>有效期</Label>
              <Select value={expiryDays} onValueChange={setExpiryDays}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="30">30 天</SelectItem>
                  <SelectItem value="90">90 天</SelectItem>
                  <SelectItem value="180">180 天</SelectItem>
                  <SelectItem value="365">1 年</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="redeem-note">备注（可选）</Label>
              <Input
                id="redeem-note"
                className="mt-1.5"
                placeholder="例如：12 月社区活动"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between rounded-control border border-border/70 bg-bg-input/40 px-3 py-2.5 text-[12px]">
              <span className="text-fg-tertiary">总面额</span>
              <span className="font-mono text-[13px] tabular text-fg">
                {formatUSD(totalAmount)}
              </span>
            </div>

            {error && <p className="text-[12px] text-danger">{error}</p>}

            <Button
              variant="primary"
              className="w-full"
              onClick={generate}
              disabled={generateMutation.isPending}
            >
              {generateMutation.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Wand2 className="size-4" />
              )}
              {generateMutation.isPending ? '生成中…' : '生成兑换码'}
            </Button>
            <p className="text-center text-[10.5px] text-fg-tertiary">
              生成操作将写入审计日志，明文不可再次查看
            </p>
          </div>
        </SectionCard>

        <Card className="overflow-hidden lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-5 py-4">
            <div>
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-fg">
                <Ticket className="size-4 text-fg-tertiary" />
                本次生成结果
              </h3>
              <p className="mt-0.5 text-[12px] text-fg-secondary">
                {generated
                  ? `${generated.length} 个兑换码 · 批次 ${generatedBatchNo} · 仅展示一次`
                  : '生成后将在此一次性展示明文'}
              </p>
            </div>
            {generated && (
              <div className="flex items-center gap-1.5">
                <Button variant="secondary" size="sm" onClick={copyAll}>
                  <Copy className="size-3.5" />
                  复制全部
                </Button>
                <Button variant="secondary" size="sm" onClick={exportCodes}>
                  <Download className="size-3.5" />
                  导出 CSV
                </Button>
              </div>
            )}
          </div>

          {!generated ? (
            <EmptyState
              icon={Ticket}
              title="尚未生成兑换码"
              description="填写左侧面额与数量后点击生成，结果会在此展示。"
            />
          ) : (
            <div className="grid max-h-[342px] grid-cols-1 gap-1.5 overflow-y-auto p-4 sm:grid-cols-2">
              {generated.map((code) => (
                <div
                  key={code}
                  className="flex items-center gap-1 rounded-[5px] border border-border/60 bg-bg-input/50 py-1.5 pl-2.5 pr-1"
                >
                  <code className="flex-1 truncate font-mono text-[11.5px] tracking-wide text-fg-secondary">
                    {code}
                  </code>
                  <CopyButton value={code} label="复制兑换码" />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div>
            <h3 className="text-[15px] font-semibold text-fg">批次记录</h3>
            <p className="mt-0.5 text-[12.5px] text-fg-secondary">
              追踪兑换码的生成、使用与作废
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              downloadCSV(
                'yuki-redemption-batches.csv',
                [
                  ['批次号', '面额', '数量', '已用', '状态', '创建时间', '过期时间', '备注'],
                  ...batches.map((b) => [
                    b.batchNo,
                    b.amount,
                    b.count,
                    b.used,
                    b.status,
                    b.createdAt,
                    b.expiresAt,
                    b.note,
                  ]),
                ],
              )
              toast.success('批次记录已导出')
            }}
          >
            <Download className="size-3.5" />
            导出全部
          </Button>
        </div>

        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>批次号</TableHead>
              <TableHead>面额</TableHead>
              <TableHead className="min-w-[150px]">使用情况</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>创建时间</TableHead>
              <TableHead>过期时间</TableHead>
              <TableHead>备注</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {batches.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={8}
                  className="py-14 text-center text-[12.5px] text-fg-tertiary"
                >
                  {batchesQuery.isLoading
                    ? '正在加载批次…'
                    : batchesQuery.isError
                      ? errorMessage(batchesQuery.error)
                      : '还没有生成过兑换码'}
                </TableCell>
              </TableRow>
            )}
            {batches.map((batch) => {
              const ratio = batch.count > 0 ? (batch.used / batch.count) * 100 : 0
              return (
                <TableRow key={batch.id}>
                  <TableCell className="font-mono text-[11.5px] text-fg-secondary">
                    {batch.batchNo}
                  </TableCell>
                  <TableCell className="font-mono text-[12px] tabular text-fg">
                    {formatUSD(batch.amount)}
                  </TableCell>
                  <TableCell>
                    <div className="w-full max-w-[160px]">
                      <div className="mb-1 flex items-center justify-between font-mono text-[10.5px] tabular text-fg-tertiary">
                        <span>
                          {batch.used} / {batch.count}
                        </span>
                        <span>{ratio.toFixed(0)}%</span>
                      </div>
                      <Progress value={ratio} className="h-1" />
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={batch.status === 'active' ? 'success' : 'default'}
                      size="sm"
                    >
                      {batch.status === 'active' ? '有效' : '已作废'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-[11.5px] text-fg-tertiary">
                    {formatDate(batch.createdAt)}
                  </TableCell>
                  <TableCell className="text-[11.5px] text-fg-tertiary">
                    {formatDate(batch.expiresAt)}
                  </TableCell>
                  <TableCell className="max-w-[160px] truncate text-[11.5px]">
                    {batch.note}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-[11.5px] text-fg-tertiary hover:text-danger"
                      disabled={batch.status === 'void'}
                      onClick={() => void voidBatch(batch)}
                    >
                      <TicketX className="size-3" />
                      作废
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </Card>
    </>
  )
}