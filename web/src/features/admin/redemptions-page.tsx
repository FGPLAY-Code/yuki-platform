import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Copy,
  Download,
  Loader2,
  Ticket,
  TicketX,
  Wand2,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from 'sonner'
import type { RedemptionBatch } from '@/types/api'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { toBatch } from '@/lib/adapters'
import { formatDate, formatUSD, quotaToUSD } from '@/lib/format'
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
  const { t } = useTranslation('admin')
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('10')
  const [count, setCount] = useState('50')
  const [expiryDays, setExpiryDays] = useState('90')
  const [note, setNote] = useState('')
  const [generated, setGenerated] = useState<string[] | null>(null)
  const [generatedBatchNo, setGeneratedBatchNo] = useState('')
  const [error, setError] = useState('')
  const [voidTarget, setVoidTarget] = useState<RedemptionBatch | null>(null)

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
      toast.success(t('redemptions.toast.generated', { count: batch.count }), {
        description: t('redemptions.toast.generatedDesc', {
          batch: batch.batchNo,
          amount: formatUSD(quotaToUSD(batch.quota) * batch.count),
        }),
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
      setError(t('redemptions.generate.errorAmount'))
      return
    }
    if (!Number.isFinite(countValue) || countValue < 1 || countValue > 500) {
      setError(t('redemptions.generate.errorCount'))
      return
    }
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      setError(t('redemptions.generate.errorExpiry'))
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
      ok
        ? t('redemptions.toast.copied', { count: generated.length })
        : t('redemptions.toast.copyFailed'),
    )
  }

  function exportCodes() {
    if (!generated) return
    downloadCSV(
      `yuki-redemption-${Date.now()}.csv`,
      [['code'], ...generated.map((code) => [code])],
    )
    toast.success(t('redemptions.toast.exported'))
  }

  async function voidBatch(batch: RedemptionBatch) {
    try {
      const result = await endpoints.adminVoidBatch(batch.batchNo)
      await queryClient.invalidateQueries({ queryKey: ['admin', 'redemptions'] })
      toast.success(t('redemptions.toast.batchVoided', { batch: batch.batchNo }), {
        description: t('redemptions.toast.batchVoidedDesc', {
          count: result.voided,
        }),
      })
    } catch (voidError) {
      toast.error(errorMessage(voidError))
    }
  }

  return (
    <>
      <PageHeader
        eyebrow={t('redemptions.eyebrow')}
        title={t('redemptions.title')}
        description={t('redemptions.description')}
        actions={
          <Badge variant="outline">
            {t('redemptions.activeBatches', {
              count: batches.filter((b) => b.status === 'active').length,
            })}
          </Badge>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-5">
        <SectionCard
          className="lg:col-span-2"
          title={t('redemptions.generate.title')}
          description={t('redemptions.generate.description')}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="redeem-amount">{t('redemptions.generate.amount')}</Label>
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
                <Label htmlFor="redeem-count">{t('redemptions.generate.count')}</Label>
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
              <Label>{t('redemptions.generate.expiry')}</Label>
              <Select value={expiryDays} onValueChange={setExpiryDays}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="30">{t('redemptions.generate.expiry30')}</SelectItem>
                  <SelectItem value="90">{t('redemptions.generate.expiry90')}</SelectItem>
                  <SelectItem value="180">{t('redemptions.generate.expiry180')}</SelectItem>
                  <SelectItem value="365">{t('redemptions.generate.expiry365')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="redeem-note">{t('redemptions.generate.note')}</Label>
              <Input
                id="redeem-note"
                className="mt-1.5"
                placeholder={t('redemptions.generate.notePlaceholder')}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between rounded-control border border-border/70 bg-bg-input/40 px-3 py-2.5 text-[12px]">
              <span className="text-fg-tertiary">{t('redemptions.generate.total')}</span>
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
              {generateMutation.isPending
                ? t('redemptions.generate.submitting')
                : t('redemptions.generate.submit')}
            </Button>
            <p className="text-center text-[10.5px] text-fg-tertiary">
              {t('redemptions.generate.footnote')}
            </p>
          </div>
        </SectionCard>

        <Card className="overflow-hidden lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-5 py-4">
            <div>
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-fg">
                <Ticket className="size-4 text-fg-tertiary" />
                {t('redemptions.result.title')}
              </h3>
              <p className="mt-0.5 text-[12px] text-fg-secondary">
                {generated
                  ? t('redemptions.result.summary', {
                      count: generated.length,
                      batch: generatedBatchNo,
                    })
                  : t('redemptions.result.placeholder')}
              </p>
            </div>
            {generated && (
              <div className="flex items-center gap-1.5">
                <Button variant="secondary" size="sm" onClick={copyAll}>
                  <Copy className="size-3.5" />
                  {t('redemptions.result.copyAll')}
                </Button>
                <Button variant="secondary" size="sm" onClick={exportCodes}>
                  <Download className="size-3.5" />
                  {t('redemptions.result.export')}
                </Button>
              </div>
            )}
          </div>

          {!generated ? (
            <EmptyState
              icon={Ticket}
              title={t('redemptions.result.emptyTitle')}
              description={t('redemptions.result.emptyDescription')}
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
                  <CopyButton value={code} label={t('redemptions.result.copyCode')} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div>
            <h3 className="text-[15px] font-semibold text-fg">
              {t('redemptions.batches.title')}
            </h3>
            <p className="mt-0.5 text-[12.5px] text-fg-secondary">
              {t('redemptions.batches.description')}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              downloadCSV(
                'yuki-redemption-batches.csv',
                [
                  [
                    t('redemptions.csv.batchNo'),
                    t('redemptions.csv.amount'),
                    t('redemptions.csv.count'),
                    t('redemptions.csv.used'),
                    t('redemptions.csv.status'),
                    t('redemptions.csv.createdAt'),
                    t('redemptions.csv.expiresAt'),
                    t('redemptions.csv.note'),
                  ],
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
              toast.success(t('redemptions.batches.exported'))
            }}
          >
            <Download className="size-3.5" />
            {t('redemptions.batches.export')}
          </Button>
        </div>

        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t('redemptions.table.batchNo')}</TableHead>
              <TableHead>{t('redemptions.table.amount')}</TableHead>
              <TableHead className="min-w-[150px]">
                {t('redemptions.table.usage')}
              </TableHead>
              <TableHead>{t('redemptions.table.status')}</TableHead>
              <TableHead>{t('redemptions.table.createdAt')}</TableHead>
              <TableHead>{t('redemptions.table.expiresAt')}</TableHead>
              <TableHead>{t('redemptions.table.note')}</TableHead>
              <TableHead className="text-right">{t('redemptions.table.actions')}</TableHead>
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
                    ? t('redemptions.batches.loading')
                    : batchesQuery.isError
                      ? errorMessage(batchesQuery.error)
                      : t('redemptions.batches.empty')}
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
                      {batch.status === 'active'
                        ? t('redemptions.status.active')
                        : t('redemptions.status.void')}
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
                      onClick={() => setVoidTarget(batch)}
                    >
                      <TicketX className="size-3" />
                      {t('redemptions.void')}
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </Card>

      <Dialog
        open={voidTarget !== null}
        onOpenChange={(open) => {
          if (!open) setVoidTarget(null)
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('redemptions.voidConfirm.title')}</DialogTitle>
            <DialogDescription>
              {t('redemptions.voidConfirm.description', {
                batch: voidTarget?.batchNo ?? '',
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setVoidTarget(null)}>
              {t('redemptions.voidConfirm.cancel')}
            </Button>
            <Button
              variant="danger-solid"
              onClick={() => {
                const target = voidTarget
                setVoidTarget(null)
                if (target) void voidBatch(target)
              }}
            >
              {t('redemptions.voidConfirm.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}