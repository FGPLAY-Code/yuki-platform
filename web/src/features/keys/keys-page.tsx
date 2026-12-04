import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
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
  formatQuota,
  formatRelative,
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
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)
  const [revealedKey, setRevealedKey] = useState<string | null>(null)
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
          ? `已禁用「${key.name}」`
          : `已启用「${key.name}」`,
      )
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => endpoints.deleteToken(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tokens'] })
      toast.success(`已删除「${deleteTarget?.name ?? ''}」`)
      setDeleteTarget(null)
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      endpoints.updateToken(id, { name }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tokens'] })
      toast.success('密钥名称已更新')
      setRenameTarget(null)
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  async function handleCreate(payload: CreateTokenPayload) {
    const result = await endpoints.createToken(payload)
    await queryClient.invalidateQueries({ queryKey: ['tokens'] })
    setCreateOpen(false)
    setRevealedKey(result.key)
    toast.success('API 密钥已创建')
  }

  return (
    <>
      <PageHeader
        title="API 密钥"
        description="创建和管理用于调用 Yuki API 的密钥。明文仅在创建时展示一次。"
        actions={
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus />
            创建 API 密钥
          </Button>
        }
      />

      <div className="mb-4 flex items-start gap-3 rounded-card border border-info/20 bg-info/[0.05] px-4 py-3">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-info" />
        <div>
          <div className="text-[12.5px] font-medium text-fg">密钥安全提示</div>
          <p className="mt-0.5 text-[12px] leading-relaxed text-fg-secondary">
            服务端仅保存密钥的 SHA-256 摘要。明文密钥在创建后<strong className="font-medium text-fg">仅展示一次</strong>
            ，请立即复制并存入密钥管理工具。
          </p>
        </div>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>名称</TableHead>
              <TableHead>密钥</TableHead>
              <TableHead>状态</TableHead>
              <TableHead className="min-w-[180px]">额度用量</TableHead>
              <TableHead>模型范围</TableHead>
              <TableHead>最近使用</TableHead>
              <TableHead className="text-right">操作</TableHead>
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
                      <CopyButton value={key.prefix} label="复制密钥前缀" />
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5 text-[12.5px]">
                      <StatusDot tone={status.tone} />
                      {status.label}
                    </span>
                  </TableCell>
                  <TableCell>
                    {ratio === null ? (
                      <span className="text-[12px] text-fg-secondary">
                        不限额 · 已用{' '}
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
                      <span className="text-[12px] text-fg-tertiary">全部模型</span>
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
                    {key.lastUsedAt ? formatRelative(key.lastUsedAt) : '从未使用'}
                  </TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label="更多操作">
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
                          重命名
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={key.status === 'expired'}
                          onSelect={() => toggleMutation.mutate(key)}
                        >
                          {key.status === 'disabled' ? '启用此密钥' : '禁用此密钥'}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-danger focus:bg-danger-subtle focus:text-danger"
                          onSelect={() => setDeleteTarget(key)}
                        >
                          <Trash2 />
                          删除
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
                    ? '正在加载密钥…'
                    : '还没有 API 密钥，点击右上角创建第一把'}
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
            重试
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
            <DialogTitle>保存你的 API 密钥</DialogTitle>
            <DialogDescription>
              这是该密钥唯一的明文展示，关闭后将无法再次获取。
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-start gap-2.5 rounded-control border border-accent/30 bg-accent-subtle px-3 py-2.5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-accent" />
            <p className="text-[12px] leading-relaxed text-fg-secondary">
              <span className="font-medium text-accent">仅此一次展示。</span>{' '}
              请立即复制并保存到安全位置，不要提交到代码仓库或公开渠道。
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
            已使用 AES-256-GCM 加密上下游渠道密钥，用户密钥不可逆存储。
          </div>

          <DialogFooter>
            <Button variant="primary" onClick={() => setRevealedKey(null)}>
              我已保存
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
            <DialogTitle>删除密钥？</DialogTitle>
            <DialogDescription>
              「{deleteTarget?.name}」将立即失效，使用该密钥的调用会返回 401。此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              取消
            </Button>
            <Button variant="danger-solid" onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}>
              确认删除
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
            <DialogTitle>重命名密钥</DialogTitle>
            <DialogDescription>
              只修改展示名称，不影响密钥本身与调用权限。
            </DialogDescription>
          </DialogHeader>
          <Input
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            placeholder="密钥名称"
            autoFocus
          />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRenameTarget(null)}>
              取消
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
              保存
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
      setError('请为密钥填写一个名称')
      return
    }
    if (!allModels && selectedModels.length === 0) {
      setError('请至少选择一个可用模型，或允许全部模型')
      return
    }
    const amount = Number(quotaUSD)
    if (!unlimited && (!Number.isFinite(amount) || amount <= 0)) {
      setError('限额密钥必须填写大于 0 的额度')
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
          <DialogTitle>创建 API 密钥</DialogTitle>
          <DialogDescription>
            为不同环境分配独立密钥，便于限额与用量归因。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor="key-name">名称</Label>
            <Input
              id="key-name"
              className="mt-1.5"
              placeholder="例如：生产环境 / 本地开发"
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
                <Label>额度上限</Label>
                <label className="flex items-center gap-1.5 text-[11.5px] text-fg-tertiary">
                  不限额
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
                  placeholder="不限额"
                  disabled={unlimited}
                  onChange={(e) => setQuotaUSD(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label>过期时间</Label>
              <Select value={expiry} onValueChange={setExpiry}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="never">永不过期</SelectItem>
                  <SelectItem value="30">30 天</SelectItem>
                  <SelectItem value="90">90 天</SelectItem>
                  <SelectItem value="365">1 年</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <Separator />

          <div>
            <div className="flex items-center justify-between">
              <div>
                <Label>模型白名单</Label>
                <p className="mt-0.5 text-[11.5px] text-fg-tertiary">
                  关闭后仅允许勾选的模型通过此密钥调用。
                </p>
              </div>
              <label className="flex items-center gap-1.5 text-[11.5px] text-fg-tertiary">
                全部模型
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
            <Label htmlFor="ip-limit">IP 限制（可选）</Label>
            <Input
              id="ip-limit"
              className="mt-1.5 font-mono text-[12.5px]"
              placeholder="203.0.113.0/24，留空表示不限来源"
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
            取消
          </Button>
          <Button
            variant="primary"
            onClick={() => void handleSubmit()}
            disabled={creating}
          >
            <KeyRound />
            {creating ? '创建中…' : '创建密钥'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}