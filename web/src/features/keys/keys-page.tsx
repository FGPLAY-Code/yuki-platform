import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useTranslation, Trans } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  KeyRound,
  MoreHorizontal,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { toast } from 'sonner'
import type { ApiKey } from '@/types/api'
import type { CreateTokenPayload } from '@/types/backend'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { toApiKey } from '@/lib/adapters'
import { modelMeta } from '@/lib/model-meta'
import {
  formatDate,
  formatQuota,
  QUOTA_PER_USD,
} from '@/lib/format'
import { PageHeader } from '@/components/shared/page-header'
import { CopyButton } from '@/components/shared/copy-button'
import { keyMap, StatusDot } from '@/components/shared/status-dot'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

export function KeysPage() {
  const { t } = useTranslation('user')
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)
  const [revealedKey, setRevealedKey] = useState<string | null>(null)
  const quickCurl = revealedKey
    ? `curl ${window.location.origin}/v1/chat/completions \\
  -H "Authorization: Bearer ${revealedKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"gpt-4o","messages":[{"role":"user","content":"Hello"}]}'`
    : ''
  const [deleteTarget, setDeleteTarget] = useState<ApiKey | null>(null)
  const [renameTarget, setRenameTarget] = useState<ApiKey | null>(null)
  const [renameValue, setRenameValue] = useState('')

  const tokensQuery = useQuery({
    queryKey: ['tokens'],
    queryFn: endpoints.listTokens,
  })
  const pricingQuery = useQuery({
    queryKey: ['pricing', 'public'],
    queryFn: endpoints.publicPricing,
    staleTime: 120_000,
  })

  const items = (tokensQuery.data?.items ?? []).map(toApiKey)
  const modelOptions = (pricingQuery.data?.items ?? []).map((item) => ({
    id: item.modelName,
    name: modelMeta(item.modelName).displayName,
  }))

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreateOpen(true)
      const next = new URLSearchParams(searchParams)
      next.delete('new')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const toggleMutation = useMutation({
    mutationFn: (key: ApiKey) =>
      endpoints.updateToken(key.id, {
        status: key.status === 'active' ? 2 : 1,
      }),
    onSuccess: (_, key) => {
      void queryClient.invalidateQueries({ queryKey: ['tokens'] })
      toast.success(
        key.status === 'active'
          ? t('keys.toast.disabled', { name: key.name })
          : t('keys.toast.enabled', { name: key.name }),
      )
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => endpoints.deleteToken(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tokens'] })
      toast.success(
        t('keys.toast.deleted', { name: deleteTarget?.name ?? '' }),
      )
      setDeleteTarget(null)
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      endpoints.updateToken(id, { name }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tokens'] })
      toast.success(t('keys.toast.renamed'))
      setRenameTarget(null)
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  async function handleCreate(payload: CreateTokenPayload) {
    const result = await endpoints.createToken(payload)
    await queryClient.invalidateQueries({ queryKey: ['tokens'] })
    setCreateOpen(false)
    setRevealedKey(result.key)
    toast.success(t('keys.toast.created'))
  }

  function lastUsedLabel(iso: string) {
    const diff = Date.now() - new Date(iso).getTime()
    const minutes = Math.floor(diff / 60_000)
    if (minutes < 1) return t('keys.lastUsed.justNow')
    if (minutes < 60) return t('keys.lastUsed.minutes', { count: minutes })
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return t('keys.lastUsed.hours', { count: hours })
    const days = Math.floor(hours / 24)
    if (days < 30) return t('keys.lastUsed.days', { count: days })
    return formatDate(iso)
  }

  return (
    <>
      <PageHeader
        title={t('keys.title')}
        description={t('keys.description')}
        actions={
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus />
            {t('keys.createAction')}
          </Button>
        }
      />

      <div className="mb-4 flex items-start gap-3 rounded-card border border-info/20 bg-info/[0.05] px-4 py-3">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-info" />
        <div>
          <div className="text-[12.5px] font-medium text-fg">
            {t('keys.security.title')}
          </div>
          <p className="mt-0.5 text-[12px] leading-relaxed text-fg-secondary">
            <Trans
              ns="user"
              i18nKey="keys.security.body"
              components={{ strong: <strong className="font-medium text-fg" /> }}
            />
          </p>
        </div>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t('keys.table.name')}</TableHead>
              <TableHead>{t('keys.table.key')}</TableHead>
              <TableHead>{t('keys.table.status')}</TableHead>
              <TableHead className="min-w-[180px]">
                {t('keys.table.quota')}
              </TableHead>
              <TableHead>{t('keys.table.models')}</TableHead>
              <TableHead>{t('keys.table.lastUsed')}</TableHead>
              <TableHead className="text-right">
                {t('keys.table.actions')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((key) => {
              const status = keyMap[key.status]
              const ratio =
                key.quotaLimit && key.quotaLimit > 0
                  ? Math.min(100, (key.quotaUsed / key.quotaLimit) * 100)
                  : null

              return (
                <TableRow key={key.id}>
                  <TableCell className="font-medium text-fg">
                    {key.name}
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5">
                      <code className="font-mono text-[11.5px] text-fg-secondary">
                        {key.prefix}
                      </code>
                      <CopyButton
                        value={key.prefix}
                        label={t('keys.copyPrefix')}
                      />
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5 text-[12.5px]">
                      <StatusDot tone={status.tone} />
                      {t(`status.key.${key.status}`)}
                    </span>
                  </TableCell>
                  <TableCell>
                    {ratio === null ? (
                      <span className="text-[12px] text-fg-secondary">
                        {t('keys.quota.unlimited')} · {t('keys.quota.used')}{' '}
                        <span className="font-mono text-fg">
                          {formatQuota(key.quotaUsed)}
                        </span>
                      </span>
                    ) : (
                      <div className="w-full max-w-[190px]">
                        <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] tabular">
                          <span className="text-fg-secondary">
                            {formatQuota(key.quotaUsed)}
                            <span className="text-fg-tertiary"> / </span>
                            {formatQuota(key.quotaLimit ?? 0)}
                          </span>
                          <span className="text-fg-tertiary">
                            {ratio.toFixed(0)}%
                          </span>
                        </div>
                        <Progress value={ratio} />
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    {key.models === null ? (
                      <span className="text-[12px] text-fg-tertiary">
                        {t('keys.models.all')}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1">
                        {key.models.slice(0, 2).map((m) => (
                          <Badge key={m} variant="outline" size="sm">
                            {m}
                          </Badge>
                        ))}
                        {key.models.length > 2 && (
                          <span className="text-[11px] text-fg-tertiary">
                            +{key.models.length - 2}
                          </span>
                        )}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-[12px]">
                    {key.lastUsedAt
                      ? lastUsedLabel(key.lastUsedAt)
                      : t('keys.lastUsed.never')}
                  </TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={t('keys.actions.more')}>
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() => {
                            setRenameTarget(key)
                            setRenameValue(key.name)
                          }}
                        >
                          {t('keys.actions.rename')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={key.status === 'expired'}
                          onSelect={() => toggleMutation.mutate(key)}
                        >
                          {key.status === 'disabled'
                            ? t('keys.actions.enable')
                            : t('keys.actions.disable')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-danger focus:bg-danger-subtle focus:text-danger"
                          onSelect={() => setDeleteTarget(key)}
                        >
                          <Trash2 />
                          {t('keys.actions.delete')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              )
            })}
            {items.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={7}
                  className="py-16 text-center text-[12.5px] text-fg-tertiary"
                >
                  {tokensQuery.isLoading
                    ? t('keys.empty.loading')
                    : t('keys.empty.none')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {tokensQuery.isError && (
        <div className="mt-3 flex items-center justify-between rounded-card border border-danger/25 bg-danger-subtle px-4 py-2.5 text-[12px] text-danger">
          <span>{errorMessage(tokensQuery.error)}</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-danger"
            onClick={() => void tokensQuery.refetch()}
          >
            {t('actions.retry')}
          </Button>
        </div>
      )}

      <CreateKeyDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={handleCreate}
        modelOptions={modelOptions}
      />

      <Dialog
        open={revealedKey !== null}
        onOpenChange={(open) => !open && setRevealedKey(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('keys.reveal.title')}</DialogTitle>
            <DialogDescription>
              {t('keys.reveal.description')}
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-start gap-2.5 rounded-control border border-accent/30 bg-accent-subtle px-3 py-2.5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-accent" />
            <p className="text-[12px] leading-relaxed text-fg-secondary">
              <Trans
                ns="user"
                i18nKey="keys.reveal.warning"
                components={{ strong: <span className="font-medium text-accent" /> }}
              />
            </p>
          </div>

          <div className="mt-4 flex items-center gap-2 rounded-control border border-border bg-bg-input p-2 pl-3">
            <code className="min-w-0 flex-1 break-all font-mono text-[13px] leading-relaxed text-fg">
              {revealedKey}
            </code>
            <CopyButton value={revealedKey ?? ''} className="text-fg-secondary" />
          </div>

          <div className="mt-3 flex items-center gap-1.5 text-[11px] text-fg-tertiary">
            <ShieldCheck className="size-3.5" />
            {t('keys.reveal.encryption')}
          </div>

          <div className="mt-4 overflow-hidden rounded-control border border-border/70 bg-bg-input/80">
            <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
              <span className="text-[11px] font-medium text-fg-secondary">
                {t('keys.reveal.quickTest')}
              </span>
              <CopyButton value={quickCurl} label={t('keys.reveal.copyCurl')} />
            </div>
            <pre className="whitespace-pre-wrap break-all p-3 font-mono text-[10.5px] leading-relaxed text-fg-secondary">
              {quickCurl}
            </pre>
            <p className="border-t border-border/60 px-3 py-2 text-[10.5px] text-fg-tertiary">
              {t('keys.reveal.quickHint')}
            </p>
          </div>

          <DialogFooter>
            <Button variant="primary" onClick={() => setRevealedKey(null)}>
              {t('keys.reveal.saved')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('keys.delete.title')}</DialogTitle>
            <DialogDescription>
              {t('keys.delete.description', { name: deleteTarget?.name })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              {t('actions.cancel')}
            </Button>
            <Button variant="danger-solid" onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}>
              {t('keys.delete.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={renameTarget !== null}
        onOpenChange={(open) => !open && setRenameTarget(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('keys.rename.title')}</DialogTitle>
            <DialogDescription>
              {t('keys.rename.description')}
            </DialogDescription>
          </DialogHeader>
          <Input
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            placeholder={t('keys.rename.placeholder')}
            autoFocus
          />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRenameTarget(null)}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!renameValue.trim() || renameMutation.isPending}
              onClick={() =>
                renameTarget &&
                renameMutation.mutate({
                  id: renameTarget.id,
                  name: renameValue.trim(),
                })
              }
            >
              {t('actions.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function CreateKeyDialog({
  open,
  onOpenChange,
  onCreated,
  modelOptions,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (payload: CreateTokenPayload) => Promise<void>
  modelOptions: { id: string; name: string }[]
}) {
  const { t } = useTranslation('user')
  const [name, setName] = useState('')
  const [unlimited, setUnlimited] = useState(true)
  const [quotaUSD, setQuotaUSD] = useState('10')
  const [expiry, setExpiry] = useState('never')
  const [allModels, setAllModels] = useState(true)
  const [selectedModels, setSelectedModels] = useState<string[]>([])
  const [ipLimit, setIpLimit] = useState('')
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!open) return
    setName('')
    setUnlimited(true)
    setQuotaUSD('10')
    setExpiry('never')
    setAllModels(true)
    setSelectedModels([])
    setIpLimit('')
    setError('')
  }, [open])

  function toggleModel(id: string) {
    setSelectedModels((list) =>
      list.includes(id) ? list.filter((m) => m !== id) : [...list, id],
    )
  }

  async function handleSubmit() {
    if (!name.trim()) {
      setError(t('keys.create.errors.nameRequired'))
      return
    }
    if (!allModels && selectedModels.length === 0) {
      setError(t('keys.create.errors.modelRequired'))
      return
    }
    const amount = Number(quotaUSD)
    if (!unlimited && (!Number.isFinite(amount) || amount <= 0)) {
      setError(t('keys.create.errors.quotaRequired'))
      return
    }

    const ipLimits = ipLimit
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    const expiredAt =
      expiry === 'never'
        ? null
        : new Date(
            Date.now() + Number(expiry) * 24 * 60 * 60 * 1000,
          ).toISOString()

    setCreating(true)
    try {
      await onCreated({
        name: name.trim(),
        unlimitedQuota: unlimited,
        remainQuota: unlimited ? 0 : Math.round(amount * QUOTA_PER_USD),
        modelLimits: allModels ? null : selectedModels,
        ipLimits: ipLimits.length ? ipLimits : null,
        expiredAt,
      })
    } catch (submitError) {
      setError(errorMessage(submitError))
    } finally {
      setCreating(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('keys.create.title')}</DialogTitle>
          <DialogDescription>
            {t('keys.create.description')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor="key-name">{t('keys.create.name')}</Label>
            <Input
              id="key-name"
              className="mt-1.5"
              placeholder={t('keys.create.namePlaceholder')}
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setError('')
              }}
              autoFocus
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between">
                <Label>{t('keys.create.quotaLabel')}</Label>
                <label className="flex items-center gap-1.5 text-[11.5px] text-fg-tertiary">
                  {t('keys.create.unlimited')}
                  <Switch
                    checked={unlimited}
                    onCheckedChange={setUnlimited}
                    className="scale-[0.85]"
                  />
                </label>
              </div>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-fg-tertiary">
                  $
                </span>
                <Input
                  type="number"
                  min={0}
                  step="0.5"
                  className="pl-7 font-mono tabular"
                  value={unlimited ? '' : quotaUSD}
                  placeholder={t('keys.create.unlimited')}
                  disabled={unlimited}
                  onChange={(e) => setQuotaUSD(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label>{t('keys.create.expiry')}</Label>
              <Select value={expiry} onValueChange={setExpiry}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="never">
                    {t('keys.create.expiryNever')}
                  </SelectItem>
                  <SelectItem value="30">{t('keys.create.expiry30')}</SelectItem>
                  <SelectItem value="90">{t('keys.create.expiry90')}</SelectItem>
                  <SelectItem value="365">
                    {t('keys.create.expiry365')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <Separator />

          <div>
            <div className="flex items-center justify-between">
              <div>
                <Label>{t('keys.create.modelWhitelist')}</Label>
                <p className="mt-0.5 text-[11.5px] text-fg-tertiary">
                  {t('keys.create.modelWhitelistHint')}
                </p>
              </div>
              <label className="flex items-center gap-1.5 text-[11.5px] text-fg-tertiary">
                {t('keys.create.allModels')}
                <Switch checked={allModels} onCheckedChange={setAllModels} />
              </label>
            </div>
            {!allModels && (
              <div className="mt-3 grid max-h-48 grid-cols-2 gap-x-4 gap-y-2 overflow-y-auto rounded-control border border-border bg-bg-input/50 p-3">
                {modelOptions.map((model) => (
                  <label
                    key={model.id}
                    className="flex cursor-pointer items-center gap-2 text-[12px] text-fg-secondary"
                  >
                    <Checkbox
                      checked={selectedModels.includes(model.id)}
                      onCheckedChange={() => toggleModel(model.id)}
                    />
                    <span className="truncate">{model.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div>
            <Label htmlFor="ip-limit">{t('keys.create.ipLimit')}</Label>
            <Input
              id="ip-limit"
              className="mt-1.5 font-mono text-[12.5px]"
              placeholder={t('keys.create.ipPlaceholder')}
              value={ipLimit}
              onChange={(e) => setIpLimit(e.target.value)}
            />
          </div>

          {error && (
            <p className="flex items-center gap-1.5 text-[12px] text-danger">
              <TriangleAlert className="size-3.5" />
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('actions.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void handleSubmit()}
            disabled={creating}
          >
            <KeyRound />
            {creating ? t('keys.create.submitting') : t('keys.create.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}