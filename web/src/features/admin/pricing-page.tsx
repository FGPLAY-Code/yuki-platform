import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Radar, RefreshCw, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import type { BackendAdminPricing } from '@/types/backend'
import type { Provider } from '@/types/api'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { modelMeta, providerLabel } from '@/lib/model-meta'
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
  provider: Provider
  input: string
  output: string
  /** 上游成本（USD / 1M tokens），留空表示成本未知 */
  costInput: string
  costOutput: string
  /** 1=已上架 2=暂停服务 3=已下架（仅后台） */
  status: number
  enabled: boolean
  dirty: boolean
}

/** 成本倍率 → USD/M；null（未知）显示为空。 */
function costUSD(ratio: number | null, completionRatio: number | null) {
  if (ratio === null) return ''
  if (completionRatio === null) return ''
  return (ratio * completionRatio * 2).toFixed(2)
}

function priceUSD(ratio: number) {
  return (ratio * 2).toFixed(2)
}

function statusKey(status: number): 'active' | 'suspended' | 'delisted' {
  if (status === 2) return 'suspended'
  if (status === 3) return 'delisted'
  return 'active'
}

function toRows(items: BackendAdminPricing[]): PriceRow[] {
  return items.map((item) => {
    const meta = modelMeta(item.modelName)
    return {
      id: item.modelName,
      name: meta.displayName,
      provider: meta.provider,
      input: priceUSD(item.modelRatio),
      output: priceUSD(item.modelRatio * item.completionRatio),
      costInput: item.costModelRatio === null ? '' : priceUSD(item.costModelRatio),
      costOutput: costUSD(item.costModelRatio, item.costCompletionRatio),
      status: item.status,
      enabled: item.enabled,
      dirty: false,
    }
  })
}

export function AdminPricingPage() {
  const { t } = useTranslation('admin')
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

  function update(
    id: string,
    field: 'input' | 'output' | 'costInput' | 'costOutput',
    value: string,
  ) {
    setRows((list) =>
      list.map((row) =>
        row.id === id ? { ...row, [field]: value, dirty: true } : row,
      ),
    )
  }

  function buildPayload(row: PriceRow) {
    // Number('') === 0：空输入必须显式拦截，否则「清空 + 保存」会把模型改成 0 价。
    const rawInput = row.input.trim()
    const rawOutput = row.output.trim()
    const input = Number(rawInput)
    const output = Number(rawOutput)
    if (rawInput === '' || !Number.isFinite(input) || input < 0) {
      throw new Error(t('pricing.error.inputInvalid'))
    }
    if (rawOutput === '' || !Number.isFinite(output) || output < 0) {
      throw new Error(t('pricing.error.outputInvalid'))
    }

    const rawCostInput = row.costInput.trim()
    const rawCostOutput = row.costOutput.trim()
    let costModelRatio: number | null = null
    let costCompletionRatio: number | null = null
    if (rawCostInput !== '' || rawCostOutput !== '') {
      const costInput = rawCostInput === '' ? 0 : Number(rawCostInput)
      const costOutput = rawCostOutput === '' ? 0 : Number(rawCostOutput)
      if (!Number.isFinite(costInput) || costInput < 0) {
        throw new Error(t('pricing.error.costInputInvalid'))
      }
      if (!Number.isFinite(costOutput) || costOutput < 0) {
        throw new Error(t('pricing.error.costOutputInvalid'))
      }
      if (costInput === 0 && costOutput > 0) {
        throw new Error(t('pricing.error.costOutputOnly'))
      }
      costModelRatio = costInput / 2
      costCompletionRatio = costInput > 0 ? costOutput / costInput : 1
    }

    return {
      modelRatio: input / 2,
      completionRatio: input > 0 ? output / input : 1,
      quotaPerCall: 0,
      enabled: row.enabled,
      status: row.status,
      costModelRatio,
      costCompletionRatio,
    }
  }

  function setStatus(id: string, status: number) {
    setRows((list) =>
      list.map((row) => (row.id === id ? { ...row, status, dirty: true } : row)),
    )
  }

  async function probeRow(id: string) {
    try {
      const result = await endpoints.adminProbeModel(id)
      if (result.ok) {
        toast.success(t('pricing.probe.ok', { name: id }), {
          description: t('pricing.probe.okDesc', {
            latency: result.latencyMs,
            status: t(`pricing.service.${statusKey(result.status)}`),
          }),
        })
      } else {
        toast.warning(t('pricing.probe.fail', { name: id }), {
          description: result.message,
        })
      }
      await queryClient.invalidateQueries({ queryKey: ['admin', 'pricing'] })
      await queryClient.invalidateQueries({ queryKey: ['pricing', 'public'] })
    } catch (error) {
      toast.error(errorMessage(error))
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
      toast.success(t('pricing.toast.saved', { name: row.name }), {
        description: t('pricing.toast.savedDesc'),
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
      toast.success(t('pricing.toast.savedAll', { count: dirtyRows.length }), {
        description: t('pricing.toast.savedAllDesc'),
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
        eyebrow={t('pricing.eyebrow')}
        title={t('pricing.title')}
        description={t('pricing.description')}
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => toast(t('pricing.syncToast'))}
            >
              <RefreshCw />
              {t('pricing.sync')}
            </Button>
            <Button
              variant="primary"
              disabled={dirtyCount === 0 || saving}
              onClick={() => void saveAll()}
            >
              <Check />
              {dirtyCount > 0
                ? t('pricing.saveAllCount', { count: dirtyCount })
                : t('pricing.saveAll')}
            </Button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t('pricing.table.model')}</TableHead>
              <TableHead>{t('pricing.table.provider')}</TableHead>
              <TableHead>{t('pricing.table.input')}</TableHead>
              <TableHead>{t('pricing.table.output')}</TableHead>
              <TableHead>{t('pricing.table.costInput')}</TableHead>
              <TableHead>{t('pricing.table.costOutput')}</TableHead>
              <TableHead>{t('pricing.table.margin')}</TableHead>
              <TableHead>{t('pricing.table.ratio')}</TableHead>
              <TableHead>{t('pricing.table.status')}</TableHead>
              <TableHead className="text-right">{t('pricing.table.save')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={10}
                  className="py-16 text-center text-[13px] text-fg-tertiary"
                >
                  {pricingQuery.isLoading
                    ? t('pricing.loading')
                    : pricingQuery.isError
                      ? errorMessage(pricingQuery.error)
                      : t('pricing.empty')}
                </TableCell>
              </TableRow>
            )}
            {rows.map((row) => {
              const ratio = Number(row.input) / 2
              const costConfigured =
                row.costInput.trim() !== '' || row.costOutput.trim() !== ''
              const price = Number(row.input)
              const cost =
                row.costInput.trim() === '' ? 0 : Number(row.costInput)
              const margin =
                costConfigured && Number.isFinite(price) && price > 0 && Number.isFinite(cost)
                  ? ((price - cost) / price) * 100
                  : null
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
                          title={t('pricing.unsaved')}
                        />
                      )}
                      <span className="font-mono text-[10.5px] text-fg-tertiary">
                        {row.id}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-[12px]">
                    {providerLabel(row.provider)}
                  </TableCell>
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
                  <TableCell>
                    <PriceInput
                      value={row.costInput}
                      onChange={(value) => update(row.id, 'costInput', value)}
                      dirty={row.dirty}
                      width="w-20"
                    />
                  </TableCell>
                  <TableCell>
                    <PriceInput
                      value={row.costOutput}
                      onChange={(value) => update(row.id, 'costOutput', value)}
                      dirty={row.dirty}
                      width="w-20"
                    />
                  </TableCell>
                  <TableCell className="font-mono text-[12px] tabular">
                    {margin === null ? (
                      <span className="text-fg-tertiary">—</span>
                    ) : (
                      <span
                        title={t('pricing.table.marginHint')}
                        className={cn(
                          margin < 0
                            ? 'text-danger'
                            : margin < 20
                              ? 'text-warning'
                              : 'text-success',
                        )}
                      >
                        {margin.toFixed(1)}%
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-[12px] tabular text-fg-secondary">
                    ×{Number.isFinite(ratio) ? ratio.toFixed(4) : '—'}
                  </TableCell>
                  <TableCell>
                    <select
                      value={row.status}
                      onChange={(e) => setStatus(row.id, Number(e.target.value))}
                      className={cn(
                        'h-8 rounded-[4px] border bg-bg-input/40 px-2 text-[12px] text-fg outline-none transition-colors',
                        'hover:border-border-strong focus:border-primary/60 focus:ring-2 focus:ring-primary/20',
                        row.status === 1
                          ? 'border-success/40'
                          : row.status === 2
                            ? 'border-warning/40'
                            : 'border-border/70 text-fg-tertiary',
                      )}
                    >
                      <option value={1}>{t('pricing.service.active')}</option>
                      <option value={2}>{t('pricing.service.suspended')}</option>
                      <option value={3}>{t('pricing.service.delisted')}</option>
                    </select>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => void probeRow(row.id)}
                        title={t('pricing.aria.probeRow')}
                        aria-label={t('pricing.aria.probeRow')}
                      >
                        <Radar className="size-3.5" />
                      </Button>
                      <Button
                        variant={row.dirty ? 'subtle' : 'ghost'}
                        size="icon-sm"
                        disabled={!row.dirty}
                        onClick={() => void saveRow(row.id)}
                        aria-label={t('pricing.aria.saveRow')}
                      >
                        <Check className="size-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </Card>

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-card border border-border/70 bg-bg-card/40 px-4 py-3">
        <Badge variant="outline" size="sm">
          {t('pricing.tip.label')}
        </Badge>
        <p className="text-[12px] text-fg-tertiary">
          {t('pricing.tip.text')}
        </p>
        <p className="text-[12px] text-fg-tertiary">{t('pricing.tip.cost')}</p>
        <span className="ml-auto flex items-center gap-1.5 text-[11.5px] text-warning">
          <TriangleAlert className="size-3.5" />
          {t('pricing.tip.audit')}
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