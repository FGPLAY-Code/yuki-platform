import { useState } from 'react'
import { useTranslation, Trans } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  CreditCard,
  Gift,
  Ticket,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/page-header'
import { SectionCard } from '@/components/shared/section-card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn, downloadCSV } from '@/lib/utils'
import { formatQuota, quotaToUSD } from '@/lib/format'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import type { BackendLog } from '@/types/backend'

type RechargeType = 'register' | 'redeem' | 'admin' | 'system'

function rechargeType(row: BackendLog): RechargeType {
  if (row.type === 3) return 'admin'
  if (row.content.includes('注册')) return 'register'
  if (row.content.includes('兑换码')) return 'redeem'
  return 'system'
}

function typeVariant(type: RechargeType) {
  if (type === 'redeem') return 'primary' as const
  if (type === 'admin') return 'info' as const
  return 'success' as const
}

export function BillingPage() {
  const { t, i18n } = useTranslation('user')
  const queryClient = useQueryClient()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState<number | null>(null)

  const selfQuery = useQuery({
    queryKey: ['self'],
    queryFn: endpoints.self,
    staleTime: 30_000,
  })
  const rechargeQuery = useQuery({
    queryKey: ['logs', 'recharge'],
    queryFn: () => endpoints.logs({ type: 1, page: 1, pageSize: 50 }),
  })
  // 管理员调整额度（type=3）也是账单的一部分，用户同样应该看得到。
  const adjustQuery = useQuery({
    queryKey: ['logs', 'admin-adjust'],
    queryFn: () => endpoints.logs({ type: 3, page: 1, pageSize: 50 }),
  })

  const balance = selfQuery.data?.quota ?? 0
  const usedQuota = selfQuery.data?.usedQuota ?? 0
  const topups: BackendLog[] = [
    ...(rechargeQuery.data?.items ?? []),
    ...(adjustQuery.data?.items ?? []),
  ].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )

  const redeemMutation = useMutation({
    mutationFn: (value: string) => endpoints.redeem(value),
    onSuccess: (result) => {
      setSuccess(result.quota)
      setCode('')
      setError('')
      void queryClient.invalidateQueries({ queryKey: ['self'] })
      void queryClient.invalidateQueries({ queryKey: ['logs', 'recharge'] })
      void queryClient.invalidateQueries({ queryKey: ['logs', 'admin-adjust'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(t('billing.redeem.success'), {
        description: t('billing.redeem.successDescription', {
          amount: formatQuota(result.quota),
          balance: formatQuota(result.balance),
        }),
      })
    },
    onError: (mutationError) => {
      const message = errorMessage(mutationError)
      setError(message)
      toast.error(message)
    },
  })

  function redeem() {
    const normalized = code.trim().toUpperCase()
    setError('')
    setSuccess(null)
    if (!/^[A-Z0-9-]{12,}$/.test(normalized)) {
      setError(t('billing.redeem.invalid'))
      return
    }
    redeemMutation.mutate(normalized)
  }

  function exportRecharge() {
    downloadCSV('yuki-recharge.csv', [
      [
        t('billing.csv.time'),
        t('billing.csv.type'),
        t('billing.csv.amount'),
        t('billing.csv.note'),
      ],
      ...topups.map((row) => [
        row.createdAt,
        t(`billing.type.${rechargeType(row)}`),
        quotaToUSD(row.quota).toFixed(2),
        row.content,
      ]),
    ])
  }

  return (
    <>
      <PageHeader
        title={t('billing.title')}
        description={t('billing.description')}
      />

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title={t('billing.redeem.title')}
          description={t('billing.redeem.description')}
          contentClassName="p-5 pt-4"
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Ticket className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-tertiary" />
              <Input
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase())
                  setError('')
                  setSuccess(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') redeem()
                }}
                placeholder="YUKI-XXXX-XXXX-XXXX-XXXX"
                className="h-11 pl-10 font-mono text-[13px] uppercase tracking-[0.06em]"
                aria-invalid={!!error}
              />
            </div>
            <Button
              variant="primary"
              size="lg"
              onClick={redeem}
              disabled={!code.trim() || redeemMutation.isPending}
              className="h-11 px-6"
            >
              {redeemMutation.isPending
                ? t('billing.redeem.submitting')
                : t('billing.redeem.submit')}
            </Button>
          </div>

          {error && <p className="mt-2 text-[12px] text-danger">{error}</p>}

          {success !== null && (
            <div className="mt-3 flex items-center gap-2.5 rounded-control border border-success/25 bg-success-subtle px-3 py-2.5">
              <CheckCircle2 className="size-4 shrink-0 text-success" />
              <p className="text-[12.5px] text-fg-secondary">
                <Trans
                  ns="user"
                  i18nKey="billing.redeem.inlineSuccess"
                  values={{
                    amount: `+${formatQuota(success)}`,
                    balance: formatQuota(balance),
                  }}
                  components={{
                    amount: <span className="font-mono text-success" />,
                    balance: <span className="font-mono text-fg" />,
                  }}
                />
              </p>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-control border border-dashed border-border bg-bg-input/40 px-3 py-2.5">
            <Ticket className="size-3.5 text-fg-tertiary" />
            <span className="text-[11.5px] text-fg-tertiary">
              {t('billing.redeem.hint')}
            </span>
          </div>

          <div className="mt-6 grid gap-3 border-t border-border/60 pt-5 sm:grid-cols-3">
            {[
              {
                step: '01',
                titleKey: 'billing.steps.enter.title',
                descKey: 'billing.steps.enter.desc',
              },
              {
                step: '02',
                titleKey: 'billing.steps.instant.title',
                descKey: 'billing.steps.instant.desc',
              },
              {
                step: '03',
                titleKey: 'billing.steps.traceable.title',
                descKey: 'billing.steps.traceable.desc',
              },
            ].map((item) => (
              <div key={item.step}>
                <div className="font-mono text-[10.5px] text-fg-tertiary">
                  {item.step}
                </div>
                <div className="mt-1 text-[12.5px] font-medium text-fg">
                  {t(item.titleKey)}
                </div>
                <div className="mt-0.5 text-[11.5px] leading-relaxed text-fg-tertiary">
                  {t(item.descKey)}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>

        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-medium text-fg-secondary">
                {t('billing.balance.title')}
              </span>
              <Wallet className="size-4 text-fg-tertiary" />
            </div>
            <div className="mt-3 font-mono text-[32px] leading-none tabular text-accent">
              {formatQuota(balance)}
            </div>
            <div className="mt-4 space-y-2 border-t border-border/60 pt-3 text-[12px]">
              <div className="flex items-center justify-between">
                <span className="text-fg-tertiary">
                  {t('billing.balance.used')}
                </span>
                <span className="font-mono tabular text-fg-secondary">
                  {formatQuota(usedQuota)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fg-tertiary">
                  {t('billing.balance.group')}
                </span>
                <span className="font-mono uppercase tabular text-fg-secondary">
                  {selfQuery.data?.group ?? 'default'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fg-tertiary">
                  {t('billing.balance.unit')}
                </span>
                <span className="font-mono text-[11px] tabular text-fg-tertiary">
                  1 USD = 500K quota
                </span>
              </div>
            </div>
          </Card>

          <Card className="relative overflow-hidden p-5">
            <div className="flex items-start justify-between">
              <div className="grid size-8 place-items-center rounded-[6px] border border-white/[0.06] bg-white/[0.03] text-fg-tertiary">
                <CreditCard className="size-4" />
              </div>
              <Badge variant="outline" size="sm">
                M3
              </Badge>
            </div>
            <div className="mt-3 text-[13px] font-medium text-fg">
              {t('billing.payment.title')}
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-fg-tertiary">
              {t('billing.payment.description')}
            </p>
            <Button
              variant="secondary"
              size="sm"
              disabled
              className="mt-3 w-full"
            >
              {t('billing.payment.soon')}
            </Button>
          </Card>
        </div>
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div>
            <h3 className="flex items-center gap-2 text-[15px] font-semibold text-fg">
              <Gift className="size-4 text-fg-tertiary" />
              {t('billing.records.title')}
            </h3>
            <p className="mt-0.5 text-[12.5px] text-fg-secondary">
              {t('billing.records.description')}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={topups.length === 0}
            onClick={exportRecharge}
          >
            {t('billing.records.export')}
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t('billing.table.time')}</TableHead>
              <TableHead>{t('billing.table.type')}</TableHead>
              <TableHead>{t('billing.table.amount')}</TableHead>
              <TableHead>{t('billing.table.note')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {topups.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={4}
                  className="py-14 text-center text-[12.5px] text-fg-tertiary"
                >
                  {rechargeQuery.isLoading
                    ? t('billing.records.loading')
                    : rechargeQuery.isError || adjustQuery.isError
                      ? errorMessage(rechargeQuery.error ?? adjustQuery.error)
                      : t('billing.records.empty')}
                </TableCell>
              </TableRow>
            )}
            {topups.map((row) => {
              const type = rechargeType(row)
              return (
                <TableRow key={row.id}>
                  <TableCell className="font-mono text-[11.5px] tabular text-fg-tertiary">
                    {new Intl.DateTimeFormat(i18n.language, {
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false,
                    }).format(new Date(row.createdAt))}
                  </TableCell>
                  <TableCell>
                    <Badge variant={typeVariant(type)} size="sm">
                      {t(`billing.type.${type}`)}
                    </Badge>
                  </TableCell>
                  <TableCell className={cn('font-mono text-[12.5px] tabular text-success')}>
                    +{formatQuota(row.quota)}
                  </TableCell>
                  <TableCell className="text-[12px] text-fg-secondary">
                    {row.content}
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