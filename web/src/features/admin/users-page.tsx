import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Download,
  MoreHorizontal,
  Search,
  ShieldAlert,
  UserRound,
} from 'lucide-react'
import { toast } from 'sonner'
import type { User, UserGroup, UserStatus } from '@/types/api'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { toUser } from '@/lib/adapters'
import {
  formatDate,
  formatQuota,
  formatRelative,
  quotaToUSD,
  QUOTA_PER_USD,
} from '@/lib/format'
import { downloadCSV } from '@/lib/utils'
import { PageHeader } from '@/components/shared/page-header'
import { Avatar } from '@/components/shared/avatar'
import { StatusDot, userStatusMap } from '@/components/shared/status-dot'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/input'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const groupVariant: Record<UserGroup, 'default' | 'primary' | 'info'> = {
  default: 'default',
  vip: 'primary',
  test: 'info',
}

const PAGE_SIZE = 50

export function AdminUsersPage() {
  const { t } = useTranslation('admin')
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState<'all' | UserGroup>('all')
  const [status, setStatus] = useState<'all' | UserStatus>('all')
  const [page, setPage] = useState(1)
  const [quotaTarget, setQuotaTarget] = useState<User | null>(null)
  const [banTarget, setBanTarget] = useState<User | null>(null)
  const [amount, setAmount] = useState('5')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', search, group, status, page],
    queryFn: () =>
      endpoints.adminUsers({
        q: search.trim() || undefined,
        group: group === 'all' ? undefined : group,
        status:
          status === 'all' ? undefined : status === 'active' ? 1 : 3,
        page,
        pageSize: PAGE_SIZE,
      }),
  })
  const rows = (usersQuery.data?.items ?? []).map(toUser)
  const total = usersQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      deltaQuota,
      status: nextStatus,
      note: auditNote,
    }: {
      id: number
      deltaQuota?: number
      status?: number
      note?: string
    }) =>
      endpoints.adminUpdateUser(id, {
        deltaQuota,
        status: nextStatus,
        note: auditNote,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] })
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] })
      toast.success(t('users.toast.auditWritten'))
      setQuotaTarget(null)
      setBanTarget(null)
    },
    onError: (mutationError) => toast.error(errorMessage(mutationError)),
  })

  function openQuota(user: User) {
    setQuotaTarget(user)
    setAmount('5')
    setNote('')
    setError('')
  }

  function applyQuota() {
    if (!quotaTarget) return
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError(t('users.adjust.invalidAmount'))
      return
    }
    setError('')
    updateMutation.mutate({
      id: quotaTarget.id,
      deltaQuota: Math.round(value * QUOTA_PER_USD),
      note: note.trim() || undefined,
    })
  }

  function toggleBan() {
    if (!banTarget) return
    updateMutation.mutate({
      id: banTarget.id,
      status: banTarget.status === 'banned' ? 1 : 3,
    })
  }

  function exportUsers() {
    downloadCSV('yuki-users.csv', [
      [
        t('users.csv.id'),
        t('users.csv.username'),
        t('users.csv.email'),
        t('users.csv.group'),
        t('users.csv.balance'),
        t('users.csv.used'),
        t('users.csv.status'),
        t('users.csv.createdAt'),
      ],
      ...rows.map((user) => [
        user.id,
        user.username,
        user.email,
        user.group,
        quotaToUSD(user.quota).toFixed(2),
        quotaToUSD(user.usedQuota).toFixed(2),
        user.status,
        user.createdAt,
      ]),
    ])
    toast.success(t('users.exported'))
  }

  return (
    <>
      <PageHeader
        eyebrow={t('users.eyebrow')}
        title={t('users.title')}
        description={t('users.description')}
        actions={
          <Button variant="secondary" onClick={exportUsers}>
            <Download />
            {t('users.export')}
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
              }}
              placeholder={t('users.searchPlaceholder')}
              className="h-8 w-[230px] pl-8 text-[12.5px]"
            />
          </div>
          <Select
            value={group}
            onValueChange={(v) => {
              setGroup(v as 'all' | UserGroup)
              setPage(1)
            }}
          >
            <SelectTrigger className="h-8 w-[126px] text-[12.5px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('users.filter.allGroups')}</SelectItem>
              <SelectItem value="default">default</SelectItem>
              <SelectItem value="vip">VIP</SelectItem>
              <SelectItem value="test">test</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v as 'all' | UserStatus)
              setPage(1)
            }}
          >
            <SelectTrigger className="h-8 w-[126px] text-[12.5px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('users.filter.allStatuses')}</SelectItem>
              <SelectItem value="active">{t('users.filter.active')}</SelectItem>
              <SelectItem value="banned">{t('users.filter.banned')}</SelectItem>
            </SelectContent>
          </Select>
          <Badge variant="outline" size="sm" className="ml-auto">
            {t('users.total', { count: total })}
          </Badge>
        </div>

        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t('users.table.user')}</TableHead>
              <TableHead>{t('users.table.group')}</TableHead>
              <TableHead>{t('users.table.balance')}</TableHead>
              <TableHead>{t('users.table.used')}</TableHead>
              <TableHead>{t('users.table.status')}</TableHead>
              <TableHead>{t('users.table.createdAt')}</TableHead>
              <TableHead>{t('users.table.lastActive')}</TableHead>
              <TableHead className="text-right">{t('users.table.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((user) => {
              const meta = userStatusMap[user.status]
              const low = user.quota < QUOTA_PER_USD
              return (
                <TableRow key={user.id}>
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={user.username} size="sm" />
                      <div>
                        <div className="text-[12.5px] font-medium text-fg">
                          {user.username}
                        </div>
                        <div className="text-[11px] text-fg-tertiary">
                          {user.email}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={groupVariant[user.group]}
                      size="sm"
                      className="uppercase"
                    >
                      {user.group}
                    </Badge>
                  </TableCell>
                  <TableCell
                    className={
                      low
                        ? 'font-mono text-[12.5px] tabular text-warning'
                        : 'font-mono text-[12.5px] tabular text-fg'
                    }
                  >
                    {formatQuota(user.quota)}
                  </TableCell>
                  <TableCell className="font-mono text-[12px] tabular">
                    {formatQuota(user.usedQuota)}
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5 text-[12px]">
                      <StatusDot tone={meta.tone} />
                      {t(`users.status.${user.status}`)}
                    </span>
                  </TableCell>
                  <TableCell className="text-[12px]">
                    {formatDate(user.createdAt)}
                  </TableCell>
                  <TableCell className="text-[12px] text-fg-tertiary">
                    {formatRelative(user.lastActiveAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t('users.actions.aria')}
                        >
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => openQuota(user)}>
                          <UserRound />
                          {t('users.actions.adjust')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() =>
                            toast(t('users.actions.resetPasswordToast'))
                          }
                        >
                          {t('users.actions.resetPassword')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-danger focus:bg-danger-subtle focus:text-danger"
                          onSelect={() => setBanTarget(user)}
                        >
                          {user.status === 'banned'
                            ? t('users.actions.unban')
                            : t('users.actions.ban')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              )
            })}
            {rows.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="py-16 text-center text-[13px] text-fg-tertiary">
                  {usersQuery.isLoading
                    ? t('users.empty.loading')
                    : usersQuery.isError
                      ? errorMessage(usersQuery.error)
                      : t('users.empty.none')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        <div className="flex items-center justify-between border-t border-border/60 px-4 py-2.5">
          <span className="text-[11.5px] text-fg-tertiary">
            {t('users.pagination.total', { count: total })}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-7"
              disabled={page <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              {t('users.pagination.prev')}
            </Button>
            <span className="font-mono text-[11px] text-fg-tertiary">
              {page} / {pageCount}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-7"
              disabled={page >= pageCount}
              onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
            >
              {t('users.pagination.next')}
            </Button>
          </div>
        </div>
      </Card>

      <Dialog
        open={quotaTarget !== null}
        onOpenChange={(open) => !open && setQuotaTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('users.adjust.title')}</DialogTitle>
            <DialogDescription>
              {quotaTarget?.username} · {quotaTarget?.email}
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-start gap-2.5 rounded-control border border-info/20 bg-info/[0.06] px-3 py-2.5">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-info" />
            <p className="text-[11.5px] leading-relaxed text-fg-secondary">
              {t('users.adjust.auditNotice')}
            </p>
          </div>

          <div className="mt-4 space-y-4">
            <div className="flex items-center justify-between rounded-control border border-border/70 bg-bg-card/50 px-3 py-2 text-[12px]">
              <span className="text-fg-tertiary">{t('users.adjust.currentBalance')}</span>
              <span className="font-mono tabular text-fg">
                {quotaTarget ? formatQuota(quotaTarget.quota) : '—'}
              </span>
            </div>

            <div>
              <Label htmlFor="quota-amount">{t('users.adjust.amount')}</Label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-fg-tertiary">
                  $
                </span>
                <Input
                  id="quota-amount"
                  type="number"
                  min={0}
                  step="0.5"
                  className="pl-7 font-mono tabular"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value)
                    setError('')
                  }}
                />
              </div>
              <div className="mt-2 flex gap-1.5">
                {[1, 5, 10, 50].map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setAmount(String(value))}
                    className="h-6 rounded-tag border border-border bg-white/[0.03] px-2 font-mono text-[11px] text-fg-secondary transition-colors hover:border-border-strong hover:text-fg"
                  >
                    +${value}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <Label htmlFor="quota-note">{t('users.adjust.note')}</Label>
              <Textarea
                id="quota-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('users.adjust.notePlaceholder')}
                className="mt-1.5 min-h-16"
              />
            </div>

            {error && <p className="text-[12px] text-danger">{error}</p>}
          </div>

          <DialogFooter>
            <Button variant="secondary" onClick={() => setQuotaTarget(null)}>
              {t('users.adjust.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={applyQuota}
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending
                ? t('users.adjust.submitting')
                : t('users.adjust.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={banTarget !== null}
        onOpenChange={(open) => !open && setBanTarget(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {banTarget?.status === 'banned'
                ? t('users.ban.unbanTitle')
                : t('users.ban.title')}
            </DialogTitle>
            <DialogDescription>
              {banTarget?.status === 'banned'
                ? t('users.ban.unbanDescription', {
                    name: banTarget?.username,
                  })
                : t('users.ban.banDescription', {
                    name: banTarget?.username,
                  })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setBanTarget(null)}>
              {t('users.ban.cancel')}
            </Button>
            <Button
              variant={
                banTarget?.status === 'banned' ? 'primary' : 'danger-solid'
              }
              onClick={toggleBan}
              disabled={updateMutation.isPending}
            >
              {banTarget?.status === 'banned'
                ? t('users.ban.confirmUnban')
                : t('users.ban.confirmBan')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}