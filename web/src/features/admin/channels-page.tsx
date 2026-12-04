import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'
import type { Channel, ChannelType } from '@/types/api'
import type { ChannelPayload, TestChannelResult } from '@/types/backend'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { toChannel } from '@/lib/adapters'
import { modelMeta } from '@/lib/model-meta'
import { PageHeader } from '@/components/shared/page-header'
import { StatusDot, healthMap } from '@/components/shared/status-dot'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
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
import { cn } from '@/lib/utils'
import { formatNumber } from '@/lib/format'

const typeLabel: Record<ChannelType, string> = {
  openai: 'OpenAI',
  azure: 'Azure',
  claude: 'Claude',
  gemini: 'Gemini',
  custom: '自定义',
}

const typeOptions: ChannelType[] = ['openai', 'azure', 'claude', 'gemini', 'custom']

const typeDefaults: Record<ChannelType, string[]> = {
  openai: ['gpt-4o', 'gpt-4o-mini', 'o4-mini'],
  azure: ['gpt-4o', 'gpt-4o-mini'],
  claude: ['claude-sonnet-4', 'claude-opus-4'],
  gemini: ['gemini-2.5-pro', 'gemini-2.5-flash'],
  custom: [],
}

const typeBadge: Record<ChannelType, 'default' | 'info' | 'primary' | 'success' | 'warning'> = {
  openai: 'primary',
  azure: 'info',
  claude: 'warning',
  gemini: 'success',
  custom: 'default',
}

const typeToInt: Record<ChannelType, number> = {
  openai: 1,
  azure: 2,
  claude: 3,
  gemini: 4,
  custom: 8,
}

export function AdminChannelsPage() {
  const queryClient = useQueryClient()
  const [testingId, setTestingId] = useState<number | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Channel | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Channel | null>(null)
  const [deleting, setDeleting] = useState(false)

  const channelsQuery = useQuery({
    queryKey: ['admin', 'channels'],
    queryFn: endpoints.adminChannels,
  })
  const pricingQuery = useQuery({
    queryKey: ['admin', 'pricing'],
    queryFn: endpoints.adminPricing,
    staleTime: 60_000,
  })

  const channels = (channelsQuery.data?.items ?? []).map(toChannel)
  const modelOptions = (pricingQuery.data?.items ?? []).map((item) => ({
    id: item.modelName,
    name: modelMeta(item.modelName).displayName,
  }))
  const healthyCount = channels.filter((item) => item.health === 'healthy').length
  const totalRequests = channels.reduce(
    (acc, item) => acc + item.todayRequests,
    0,
  )

  async function testChannel(channel: Channel) {
    setTestingId(channel.id)
    try {
      const result = await endpoints.adminTestChannel(channel.id)
      toast[result.ok ? 'success' : 'error'](`「${channel.name}」${result.message}`, {
        description: `延迟 ${result.latencyMs}ms · HTTP ${result.status}`,
      })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'channels'] })
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setTestingId(null)
    }
  }

  async function toggleEnabled(channel: Channel) {
    try {
      await endpoints.adminSetChannelStatus(channel.id, channel.enabled ? 2 : 1)
      await queryClient.invalidateQueries({ queryKey: ['admin', 'channels'] })
      toast.success(
        channel.enabled
          ? `已停用「${channel.name}」`
          : `已启用「${channel.name}」`,
      )
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  function openCreate() {
    setEditing(null)
    setDialogOpen(true)
  }

  function openEdit(channel: Channel) {
    setEditing(channel)
    setDialogOpen(true)
  }

  async function saveChannel(payload: ChannelPayload) {
    if (editing) {
      await endpoints.adminUpdateChannel(editing.id, payload)
      toast.success('渠道已更新')
    } else {
      await endpoints.adminCreateChannel(payload)
      toast.success('渠道已创建')
    }
    await queryClient.invalidateQueries({ queryKey: ['admin', 'channels'] })
    setDialogOpen(false)
  }

  async function removeChannel() {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await endpoints.adminDeleteChannel(deleteTarget.id)
      await queryClient.invalidateQueries({ queryKey: ['admin', 'channels'] })
      toast.success(`已删除「${deleteTarget.name}」`)
      setDeleteTarget(null)
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="管理 · 渠道"
        title="渠道管理"
        description="上游协议接入、权重路由与健康探活。渠道密钥加密存储且永不回显。"
        actions={
          <Button variant="primary" onClick={openCreate}>
            <Plus />
            新建渠道
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-card border border-border/70 bg-bg-card/50 px-4 py-2.5 text-[12px] text-fg-tertiary">
        <span className="flex items-center gap-1.5">
          <Server className="size-3.5" />
          共 <span className="font-mono text-fg-secondary">{channels.length}</span> 个渠道
        </span>
        <span className="h-3 w-px bg-border" />
        <span>
          健康{' '}
          <span className="font-mono text-success">
            {healthyCount}/{channels.length}
          </span>
        </span>
        <span className="h-3 w-px bg-border" />
        <span>
          今日请求{' '}
          <span className="font-mono text-fg-secondary">
            {formatNumber(totalRequests)}
          </span>
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <StatusDot tone="success" />
          自动探活 · 5 分钟
        </span>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>渠道</TableHead>
              <TableHead>类型</TableHead>
              <TableHead>模型</TableHead>
              <TableHead>权重 / 优先级</TableHead>
              <TableHead>健康</TableHead>
              <TableHead>延迟</TableHead>
              <TableHead>今日请求</TableHead>
              <TableHead>启用</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {channels.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={9}
                  className="py-16 text-center text-[13px] text-fg-tertiary"
                >
                  {channelsQuery.isLoading
                    ? '正在加载渠道…'
                    : channelsQuery.isError
                      ? errorMessage(channelsQuery.error)
                      : '还没有配置上游渠道，点击右上角新建'}
                </TableCell>
              </TableRow>
            )}
            {channels.map((channel) => {
              const health = healthMap[channel.health]
              const testing = testingId === channel.id
              return (
                <TableRow key={channel.id}>
                  <TableCell>
                    <div className="max-w-[200px]">
                      <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-fg">
                        {channel.name}
                        {channel.health === 'down' && (
                          <Badge variant="danger" size="sm">
                            摘除
                          </Badge>
                        )}
                      </div>
                      <div className="truncate font-mono text-[10.5px] text-fg-tertiary">
                        {channel.baseUrl}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={typeBadge[channel.type]} size="sm">
                      {typeLabel[channel.type]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-[12px]">
                    <span className="font-mono text-fg-secondary">
                      {channel.models.length}
                    </span>{' '}
                    个
                  </TableCell>
                  <TableCell className="font-mono text-[12px] tabular">
                    <span className="text-fg">{channel.weight}</span>
                    <span className="text-fg-tertiary"> / {channel.priority}</span>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span className="inline-flex items-center gap-1.5 text-[12px]">
                        <StatusDot tone={health.tone} />
                        {health.label}
                      </span>
                      <span className="mt-0.5 font-mono text-[10px] text-fg-tertiary">
                        错误率 {channel.errorRate.toFixed(1)}%
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-[12px] tabular">
                    {channel.latencyMs ? `${channel.latencyMs}ms` : '—'}
                  </TableCell>
                  <TableCell className="font-mono text-[12px] tabular text-fg-secondary">
                    {formatNumber(channel.todayRequests)}
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={channel.enabled}
                      onCheckedChange={() => toggleEnabled(channel)}
                      aria-label="启用渠道"
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[11.5px]"
                        disabled={testing}
                        onClick={() => testChannel(channel)}
                      >
                        {testing ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Zap className="size-3" />
                        )}
                        {testing ? '测试中' : '测试'}
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label="渠道操作">
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => openEdit(channel)}>
                            编辑渠道
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => toast('权重与优先级可在编辑中调整')}
                          >
                            调整路由权重
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-danger focus:bg-danger-subtle focus:text-danger"
                            onSelect={() => setDeleteTarget(channel)}
                          >
                            <Trash2 />
                            删除
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </Card>

      <ChannelDialog
        key={editing?.id ?? 'create'}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        channel={editing}
        modelOptions={modelOptions}
        onSave={saveChannel}
        onTest={
          editing
            ? () => endpoints.adminTestChannel(editing.id)
            : undefined
        }
      />

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>删除渠道？</DialogTitle>
            <DialogDescription>
              「{deleteTarget?.name}」及其路由索引会被删除，使用该渠道的模型请求将自动切换到其他可用渠道。此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              取消
            </Button>
            <Button
              variant="danger-solid"
              onClick={() => void removeChannel()}
              disabled={deleting}
            >
              {deleting ? '删除中…' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function ChannelDialog({
  open,
  onOpenChange,
  channel,
  modelOptions,
  onSave,
  onTest,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  channel: Channel | null
  modelOptions: { id: string; name: string }[]
  onSave: (payload: ChannelPayload) => Promise<void>
  onTest?: () => Promise<TestChannelResult>
}) {
  const [name, setName] = useState(channel?.name ?? '')
  const [type, setType] = useState<ChannelType>(channel?.type ?? 'openai')
  const [baseUrl, setBaseUrl] = useState(channel?.baseUrl ?? '')
  const [apiKey, setApiKey] = useState('')
  const [selectedModels, setSelectedModels] = useState<string[]>(
    channel?.models ?? typeDefaults.openai,
  )
  const [weight, setWeight] = useState(String(channel?.weight ?? 10))
  const [priority, setPriority] = useState(String(channel?.priority ?? 1))
  const [group, setGroup] = useState(channel?.group ?? 'default')
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testResult, setTestResult] = useState<{
    ok: boolean
    latency: number
  } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setTestResult(null)
  }, [open])

  function changeType(next: ChannelType) {
    setType(next)
    setTestResult(null)
    if (!channel) setSelectedModels(typeDefaults[next])
  }

  function toggleModel(id: string) {
    setSelectedModels((list) =>
      list.includes(id) ? list.filter((m) => m !== id) : [...list, id],
    )
  }

  async function testConnection() {
    if (!onTest) {
      toast('请先保存渠道，再使用真实配置探活')
      return
    }
    setTesting(true)
    setTestResult(null)
    try {
      const result = await onTest()
      setTestResult({ ok: result.ok, latency: result.latencyMs })
      if (!result.ok) setError(result.message)
    } catch (testError) {
      setError(errorMessage(testError))
    } finally {
      setTesting(false)
    }
  }

  async function submit() {
    if (!name.trim()) {
      setError('请填写渠道名称')
      return
    }
    if (!baseUrl.trim()) {
      setError('请填写 Base URL')
      return
    }
    if (selectedModels.length === 0) {
      setError('请至少选择一个模型')
      return
    }
    setError('')
    setSaving(true)
    try {
      await onSave({
        name: name.trim(),
        type: typeToInt[type],
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        models: selectedModels,
        groups: [group],
        weight: Math.max(1, Number(weight) || 1),
        priority: Math.max(0, Number(priority) || 0),
        status: channel?.rawStatus ?? 1,
        testModel: channel?.testModel || selectedModels[0],
        autoBan: channel?.autoBan ?? true,
        modelMapping: channel?.modelMapping ?? null,
      })
    } catch (submitError) {
      setError(errorMessage(submitError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{channel ? '编辑渠道' : '新建渠道'}</DialogTitle>
          <DialogDescription>
            渠道密钥加密存储，保存后不再回显。修改留空表示保持原密钥。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="channel-name">渠道名称</Label>
              <Input
                id="channel-name"
                className="mt-1.5"
                placeholder="例如：OpenAI 主渠道"
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  setError('')
                }}
                autoFocus
              />
            </div>
            <div>
              <Label>分组</Label>
              <Select value={group} onValueChange={setGroup}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">default</SelectItem>
                  <SelectItem value="vip">vip</SelectItem>
                  <SelectItem value="test">test</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label>协议类型</Label>
            <div className="mt-1.5 grid grid-cols-5 gap-1.5">
              {typeOptions.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => changeType(option)}
                  className={cn(
                    'rounded-control border px-2 py-2 text-[11.5px] transition-colors',
                    type === option
                      ? 'border-primary/50 bg-primary-subtle text-fg'
                      : 'border-border bg-bg-input/50 text-fg-tertiary hover:border-border-strong hover:text-fg-secondary',
                  )}
                >
                  {typeLabel[option]}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="channel-url">Base URL</Label>
              <Input
                id="channel-url"
                className="mt-1.5 font-mono text-[12.5px]"
                placeholder={
                  type === 'azure'
                    ? 'https://{resource}.openai.azure.com'
                    : 'https://api.example.com/v1'
                }
                value={baseUrl}
                onChange={(e) => {
                  setBaseUrl(e.target.value)
                  setTestResult(null)
                  setError('')
                }}
              />
            </div>
            <div>
              <Label htmlFor="channel-key">上游密钥</Label>
              <Input
                id="channel-key"
                type="password"
                className="mt-1.5 font-mono text-[12.5px]"
                placeholder={
                  channel?.keyConfigured
                    ? '•••••••• 已配置，留空不修改'
                    : 'sk-…'
                }
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>可用模型</Label>
              <span className="text-[11px] text-fg-tertiary">
                已选 {selectedModels.length} 个
              </span>
            </div>
            <div className="mt-2 grid max-h-32 grid-cols-2 gap-x-4 gap-y-2 overflow-y-auto rounded-control border border-border bg-bg-input/40 p-3 sm:grid-cols-3">
              {modelOptions.map((model) => (
                <label
                  key={model.id}
                  className="flex cursor-pointer items-center gap-2 text-[11.5px] text-fg-secondary"
                >
                  <Checkbox
                    checked={selectedModels.includes(model.id)}
                    onCheckedChange={() => toggleModel(model.id)}
                  />
                  <span className="truncate">{model.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="channel-weight">权重</Label>
              <Input
                id="channel-weight"
                type="number"
                min={1}
                className="mt-1.5 font-mono tabular"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
              />
              <p className="mt-1 text-[10.5px] text-fg-tertiary">
                同优先级内按权重随机分流
              </p>
            </div>
            <div>
              <Label htmlFor="channel-priority">优先级</Label>
              <Input
                id="channel-priority"
                type="number"
                min={0}
                className="mt-1.5 font-mono tabular"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              />
              <p className="mt-1 text-[10.5px] text-fg-tertiary">
                数值越大越优先（同优先级按权重分流）
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-control border border-border/70 bg-bg-input/40 px-3 py-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={testConnection}
              disabled={testing}
            >
              {testing ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <RefreshCw className="size-3.5" />
              )}
              {testing ? '正在探活…' : '测试连接'}
            </Button>
            {testResult && (
              <span className="flex items-center gap-1.5 text-[11.5px]">
                <StatusDot tone={testResult.ok ? 'success' : 'danger'} />
                <span className={testResult.ok ? 'text-success' : 'text-danger'}>
                  {testResult.ok ? '连接正常' : '连接失败'}
                </span>
                <span className="font-mono text-fg-tertiary">
                  · {testResult.latency}ms
                </span>
              </span>
            )}
            <span className="ml-auto text-[10.5px] text-fg-tertiary">
              {onTest
                ? '探活使用已保存的配置真实调用 /models'
                : '保存后可测试连接'}
            </span>
          </div>

          {error && <p className="text-[12px] text-danger">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            variant="primary"
            onClick={() => void submit()}
            disabled={saving}
          >
            {saving ? '保存中…' : channel ? '保存更改' : '创建渠道'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}