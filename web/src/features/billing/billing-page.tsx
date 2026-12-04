import { useState } from 'react'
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
import { formatQuota } from '@/lib/format'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import type { BackendLog } from '@/types/backend'

function rechargeType(content: string) {
  if (content.includes('注册')) return '注册赠送'
  if (content.includes('兑换码')) return '兑换码'
  if (content.includes('管理员')) return '管理员发放'
  return '系统入账'
}

function typeVariant(type: string) {
  if (type === '兑换码') return 'primary' as const
  if (type === '管理员发放') return 'info' as const
  return 'success' as const
}

export function BillingPage() {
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

  const balance = selfQuery.data?.quota ?? 0
  const usedQuota = selfQuery.data?.usedQuota ?? 0
  const topups: BackendLog[] = rechargeQuery.data?.items ?? []

  const redeemMutation = useMutation({
    mutationFn: (value: string) => endpoints.redeem(value),
    onSuccess: (result) => {
      setSuccess(result.quota)
      setCode('')
      setError('')
      void queryClient.invalidateQueries({ queryKey: ['self'] })
      void queryClient.invalidateQueries({ queryKey: ['logs', 'recharge'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success('兑换成功', {
        description: `已充值 ${formatQuota(result.quota)}，当前余额 ${formatQuota(result.balance)}`,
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
      setError('兑换码格式不正确，请检查后重试')
      return
    }
    redeemMutation.mutate(normalized)
  }

  function exportRecharge() {
    downloadCSV('yuki-recharge.csv', [
      ['时间', '类型', '金额USD', '说明'],
      ...topups.map((row) => [
        row.createdAt,
        rechargeType(row.content),
        (row.quota / 500_000).toFixed(2),
        row.content,
      ]),
    ])
  }

  return (
    <>
      <PageHeader
        title="充值兑换"
        description="使用兑换码为账户充值。兑换即时到账，可在下方流水中追溯。"
      />

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title="兑换码充值"
          description="输入管理员发放的兑换码，面额直接充入账户余额。"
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
              {redeemMutation.isPending ? '兑换中…' : '立即兑换'}
            </Button>
          </div>

          {error && <p className="mt-2 text-[12px] text-danger">{error}</p>}

          {success !== null && (
            <div className="mt-3 flex items-center gap-2.5 rounded-control border border-success/25 bg-success-subtle px-3 py-2.5">
              <CheckCircle2 className="size-4 shrink-0 text-success" />
              <p className="text-[12.5px] text-fg-secondary">
                兑换成功，已到账{' '}
                <span className="font-mono text-success">
                  +{formatQuota(success)}
                </span>
                。当前余额{' '}
                <span className="font-mono text-fg">{formatQuota(balance)}</span>
              </p>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-control border border-dashed border-border bg-bg-input/40 px-3 py-2.5">
            <Ticket className="size-3.5 text-fg-tertiary" />
            <span className="text-[11.5px] text-fg-tertiary">
              兑换码由管理员在「管理 · 兑换码」中批量生成，明文仅展示一次。
            </span>
          </div>

          <div className="mt-6 grid gap-3 border-t border-border/60 pt-5 sm:grid-cols-3">
            {[
              { step: '01', title: '输入兑换码', desc: '不区分大小写，空格自动忽略' },
              { step: '02', title: '即时到账', desc: '写入账户余额并生成流水' },
              { step: '03', title: '流水可查', desc: '每一次变动都有据可依' },
            ].map((item) => (
              <div key={item.step}>
                <div className="font-mono text-[10.5px] text-fg-tertiary">
                  {item.step}
                </div>
                <div className="mt-1 text-[12.5px] font-medium text-fg">
                  {item.title}
                </div>
                <div className="mt-0.5 text-[11.5px] leading-relaxed text-fg-tertiary">
                  {item.desc}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>

        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-medium text-fg-secondary">
                当前余额
              </span>
              <Wallet className="size-4 text-fg-tertiary" />
            </div>
            <div className="mt-3 font-mono text-[32px] leading-none tabular text-accent">
              {formatQuota(balance)}
            </div>
            <div className="mt-4 space-y-2 border-t border-border/60 pt-3 text-[12px]">
              <div className="flex items-center justify-between">
                <span className="text-fg-tertiary">累计已用</span>
                <span className="font-mono tabular text-fg-secondary">
                  {formatQuota(usedQuota)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fg-tertiary">账号分组</span>
                <span className="font-mono uppercase tabular text-fg-secondary">
                  {selfQuery.data?.group ?? 'default'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fg-tertiary">计费单位</span>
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
            <div className="mt-3 text-[13px] font-medium text-fg">在线支付</div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-fg-tertiary">
              Stripe / 易支付收银台与发票信息将在 M3 迭代上线。
            </p>
            <Button
              variant="secondary"
              size="sm"
              disabled
              className="mt-3 w-full"
            >
              即将开放
            </Button>
          </Card>
        </div>
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div>
            <h3 className="flex items-center gap-2 text-[15px] font-semibold text-fg">
              <Gift className="size-4 text-fg-tertiary" />
              充值记录
            </h3>
            <p className="mt-0.5 text-[12.5px] text-fg-secondary">
              最近 50 条额度入账流水
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={topups.length === 0}
            onClick={exportRecharge}
          >
            导出 CSV
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>时间</TableHead>
              <TableHead>类型</TableHead>
              <TableHead>金额</TableHead>
              <TableHead>说明</TableHead>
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
                    ? '正在加载充值记录…'
                    : rechargeQuery.isError
                      ? errorMessage(rechargeQuery.error)
                      : '暂无充值记录'}
                </TableCell>
              </TableRow>
            )}
            {topups.map((row) => {
              const type = rechargeType(row.content)
              return (
                <TableRow key={row.id}>
                  <TableCell className="font-mono text-[11.5px] tabular text-fg-tertiary">
                    {new Intl.DateTimeFormat('zh-CN', {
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
                      {type}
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