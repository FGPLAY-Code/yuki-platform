import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, RefreshCw, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import type { BackendPricing } from '@/types/backend'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { modelMeta } from '@/lib/model-meta'
import { StatusDot } from '@/components/shared/status-dot'
import { PageHeader } from '@/components/shared/page-header'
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
import { cn } from '@/lib/utils'

interface PriceRow {
  id: string
  name: string
  provider: string
  input: string
  output: string
  enabled: boolean
  dirty: boolean
}

function toRows(items: BackendPricing[]): PriceRow[] {
  return items.map((item) => {
    const meta = modelMeta(item.modelName)
    return {
      id: item.modelName,
      name: meta.displayName,
      provider: meta.provider,
      input: (item.modelRatio * 2).toFixed(2),
      output: (item.modelRatio * item.completionRatio * 2).toFixed(2),
      enabled: item.enabled,
      dirty: false,
    }
  })
}

export function AdminPricingPage() {
  const queryClient = useQueryClient()
  const [rows, setRows] = useState<PriceRow[]>([])
  const [saving, setSaving] = useState(false)

  const pricingQuery = useQuery({
    queryKey: ['admin', 'pricing'],
    queryFn: endpoints.adminPricing,
  })

  useEffect(() => {
    if (!pricingQuery.data) return
    setRows((previous) =>
      previous.some((row) => row.dirty)
        ? previous
        : toRows(pricingQuery.data.items),
    )
  }, [pricingQuery.data])

  const dirtyCount = rows.filter((row) => row.dirty).length

  function update(id: string, field: 'input' | 'output', value: string) {
    setRows((list) =>
      list.map((row) =>
        row.id === id ? { ...row, [field]: value, dirty: true } : row,
      ),
    )
  }

  function buildPayload(row: PriceRow) {
    const input = Number(row.input)
    const output = Number(row.output)
    if (!Number.isFinite(input) || input < 0) {
      throw new Error('输入价格必须是非负数字')
    }
    if (!Number.isFinite(output) || output < 0) {
      throw new Error('输出价格必须是非负数字')
    }
    return {
      modelRatio: input / 2,
      completionRatio: input > 0 ? output / input : 1,
      quotaPerCall: 0,
      enabled: row.enabled,
    }
  }

  async function saveRow(id: string) {
    const row = rows.find((item) => item.id === id)
    if (!row) return
    try {
      const payload = buildPayload(row)
      await endpoints.adminUpdatePricing(row.id, payload)
      setRows((list) =>
        list.map((item) => (item.id === id ? { ...item, dirty: false } : item)),
      )
      await queryClient.invalidateQueries({ queryKey: ['admin', 'pricing'] })
      await queryClient.invalidateQueries({ queryKey: ['pricing', 'public'] })
      toast.success(`「${row.name}」计价已保存`, {
        description: '已写入审计日志',
      })
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function saveAll() {
    const dirtyRows = rows.filter((row) => row.dirty)
    if (dirtyRows.length === 0) return
    setSaving(true)
    try {
      for (const row of dirtyRows) {
        await endpoints.adminUpdatePricing(row.id, buildPayload(row))
      }
      setRows((list) => list.map((row) => ({ ...row, dirty: false })))
      await queryClient.invalidateQueries({ queryKey: ['admin', 'pricing'] })
      await queryClient.invalidateQueries({ queryKey: ['pricing', 'public'] })
      toast.success(`已保存 ${dirtyRows.length} 个模型的价格`, {
        description: '新价格对下一个请求立即生效',
      })
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="管理 · 计价"
        title="计价管理"
        description="维护模型倍率与展示单价。输入输出价格锚定 USD / 1M tokens。"
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() =>
                toast('上游定价同步将在 M2 提供，当前请手动维护')
              }
            >
              <RefreshCw />
              同步上游
            </Button>
            <Button
              variant="primary"
              disabled={dirtyCount === 0 || saving}
              onClick={() => void saveAll()}
            >
              <Check />
              保存全部{dirtyCount > 0 ? `（${dirtyCount}）` : ''}
            </Button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>模型</TableHead>
              <TableHead>厂商</TableHead>
              <TableHead>输入 · $/1M</TableHead>
              <TableHead>输出 · $/1M</TableHead>
              <TableHead>倍率</TableHead>
              <TableHead>状态</TableHead>
              <TableHead className="text-right">保存</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={7}
                  className="py-16 text-center text-[13px] text-fg-tertiary"
                >
                  {pricingQuery.isLoading
                    ? '正在加载计价…'
                    : pricingQuery.isError
                      ? errorMessage(pricingQuery.error)
                      : '暂无模型计价'}
                </TableCell>
              </TableRow>
            )}
            {rows.map((row) => {
              const ratio = Number(row.input) / 2
              return (
                <TableRow key={row.id}>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12.5px] font-medium text-fg">
                        {row.name}
                      </span>
                      {row.dirty && (
                        <span
                          className="size-1.5 rounded-full bg-primary"
                          title="未保存"
                        />
                      )}
                      <span className="font-mono text-[10.5px] text-fg-tertiary">
                        {row.id}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-[12px]">{row.provider}</TableCell>
                  <TableCell>
                    <PriceInput
                      value={row.input}
                      onChange={(value) => update(row.id, 'input', value)}
                      dirty={row.dirty}
                    />
                  </TableCell>
                  <TableCell>
                    <PriceInput
                      value={row.output}
                      onChange={(value) => update(row.id, 'output', value)}
                      dirty={row.dirty}
                    />
                  </TableCell>
                  <TableCell className="font-mono text-[12px] tabular text-fg-secondary">
                    ×{Number.isFinite(ratio) ? ratio.toFixed(4) : '—'}
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5 text-[12px]">
                      <StatusDot tone={row.enabled ? 'success' : 'neutral'} />
                      {row.enabled ? '启用' : '停用'}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant={row.dirty ? 'subtle' : 'ghost'}
                      size="icon-sm"
                      disabled={!row.dirty}
                      onClick={() => void saveRow(row.id)}
                      aria-label="保存此行"
                    >
                      <Check className="size-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </Card>

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-card border border-border/70 bg-bg-card/40 px-4 py-3">
        <Badge variant="outline" size="sm">
          提示
        </Badge>
        <p className="text-[12px] text-fg-tertiary">
          倍率 = 输入单价 ÷ $0.50；输出倍率由「输出价 ÷ 输入价」自动推导。修改价格不会影响已结算的历史请求。
        </p>
        <span className="ml-auto flex items-center gap-1.5 text-[11.5px] text-warning">
          <TriangleAlert className="size-3.5" />
          计价变更将写入审计日志
        </span>
      </div>
    </>
  )
}

function PriceInput({
  value,
  onChange,
  dirty,
  width = 'w-24',
}: {
  value: string
  onChange: (value: string) => void
  dirty: boolean
  width?: string
}) {
  return (
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      inputMode="decimal"
      className={cn(
        'h-8 rounded-[4px] border bg-bg-input/40 px-2 font-mono text-[12px] tabular text-fg outline-none transition-colors',
        'hover:border-border-strong focus:border-primary/60 focus:ring-2 focus:ring-primary/20',
        width,
        dirty ? 'border-primary/50 bg-primary/[0.08]' : 'border-border/70',
      )}
    />
  )
}