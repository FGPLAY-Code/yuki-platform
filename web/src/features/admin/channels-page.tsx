import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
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

const typeLabelKeys: Record<ChannelType, string> = {
  openai: 'channels.types.openai',
  azure: 'channels.types.azure',
  claude: 'channels.types.claude',
  gemini: 'channels.types.gemini',
  responses: 'channels.types.responses',
  custom: 'channels.types.custom',
}

const typeOptions: ChannelType[] = [
  'openai',
  'azure',
  'claude',
  'gemini',
  'responses',
  'custom',
]

const typeDefaults: Record<ChannelType, string[]> = {
  openai: ['gpt-4o', 'gpt-4o-mini', 'o4-mini'],
  azure: ['gpt-4o', 'gpt-4o-mini'],
  claude: ['claude-sonnet-4', 'claude-opus-4'],
  gemini: ['gemini-2.5-pro', 'gemini-2.5-flash'],
  responses: [],
  custom: [],
}

const typeBaseUrls: Record<ChannelType, string> = {
  openai: 'https://api.openai.com',
  azure: 'https://{resource}.openai.azure.com',
  claude: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
  responses: 'https://api.openai.com',
  custom: 'https://api.example.com/v1',
}

const typeBadge: Record<ChannelType, 'default' | 'info' | 'primary' | 'success' | 'warning'> = {
  openai: 'primary',
  azure: 'info',
  claude: 'warning',
  gemini: 'success',
  responses: 'info',
  custom: 'default',
}

const typeToInt: Record<ChannelType, number> = {
  openai: 1,
  azure: 2,
  claude: 3,
  gemini: 4,
  responses: 5,
  custom: 8,
}

export function AdminChannelsPage() {
  const { t } = useTranslation('admin')
  const queryClient = useQueryClient()
  const [testingId, setTestingId] = useState<number | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Channel | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Channel | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [applying, setApplying] = useState(false)

  const channelsQuery = useQuery({
    queryKey: ['admin', 'channels'],
    queryFn: endpoints.adminChannels,
  })
  const suggestionsQuery = useQuery({
    queryKey: ['admin', 'channel-suggestions'],
    queryFn: endpoints.adminChannelSuggestions,
    staleTime: 60_000,
  })
  const suggestions = suggestionsQuery.data?.items ?? []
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

  function invalidateCatalog() {
    void queryClient.invalidateQueries({ queryKey: ['pricing', 'public'] })
    void queryClient.invalidateQueries({ queryKey: ['models', 'mine'] })
    void queryClient.invalidateQueries({ queryKey: ['user', 'models'] })
  }

  async function testChannel(channel: Channel) {
    setTestingId(channel.id)
    try {
      const result = await endpoints.adminTestChannel(channel.id)
      toast[result.ok ? 'success' : 'error'](
        t(result.ok ? 'channels.test.success' : 'channels.test.failed', {
          name: channel.name,
        }),
        {
          description: t('channels.test.description', {
            latency: result.latencyMs,
            status: result.status,
          }),
        },
      )
      await queryClient.invalidateQueries({ queryKey: ['admin', 'channels'] })
      if (result.ok) invalidateCatalog()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setTestingId(null)
    }
  }

  async function applySuggestions() {
    setApplying(true)
    try {
      const result = await endpoints.adminApplyChannelSuggestions()
      toast.success(t('channels.suggestions.applied', { count: result.applied }))
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'channels'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'channel-suggestions'] }),
      ])
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setApplying(false)
    }
  }

  async function toggleEnabled(channel: Channel) {
    try {
      await endpoints.adminSetChannelStatus(channel.id, channel.enabled ? 2 : 1)
      await queryClient.invalidateQueries({ queryKey: ['admin', 'channels'] })
      invalidateCatalog()
      toast.success(
        channel.enabled
          ? t('channels.toast.disabled', { name: channel.name })
          : t('channels.toast.enabled', { name: channel.name }),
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
      toast.success(t('channels.toast.updated'))
    } else {
      await endpoints.adminCreateChannel(payload)
      toast.success(t('channels.toast.created'))
    }
    await queryClient.invalidateQueries({ queryKey: ['admin', 'channels'] })
    invalidateCatalog()
    setDialogOpen(false)
  }

  async function removeChannel() {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await endpoints.adminDeleteChannel(deleteTarget.id)
      await queryClient.invalidateQueries({ queryKey: ['admin', 'channels'] })
      invalidateCatalog()
      toast.success(t('channels.toast.deleted', { name: deleteTarget.name }))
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
        eyebrow={t('channels.eyebrow')}
        title={t('channels.title')}
        description={t('channels.description')}
        actions={
          <Button variant="primary" onClick={openCreate}>
            <Plus />
            {t('channels.create')}
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-card border border-border/70 bg-bg-card/50 px-4 py-2.5 text-[12px] text-fg-tertiary">
        <span className="flex items-center gap-1.5">
          <Server className="size-3.5" />
          {t('channels.summary.total', { count: channels.length })}
        </span>
        <span className="h-3 w-px bg-border" />
        <span>
          {t('channels.summary.healthy', {
            healthy: healthyCount,
            total: channels.length,
          })}
        </span>
        <span className="h-3 w-px bg-border" />
        <span>{t('channels.summary.todayRequests', { count: totalRequests })}</span>
        <span className="ml-auto flex items-center gap-1.5">
          <StatusDot tone="success" />
          {t('channels.summary.autoProbe')}
        </span>
      </div>

      {suggestions.length > 0 && (
        <Card className="mb-4 border-primary/25 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-[13.5px] font-medium text-fg">
                {t('channels.suggestions.title')}
              </h3>
              <p className="mt-0.5 text-[11.5px] text-fg-tertiary">
                {t('channels.suggestions.description')}
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void applySuggestions()} disabled={applying}>
              {applying ? <Loader2 className="animate-spin" /> : <Zap />}
              {t('channels.suggestions.apply')}
            </Button>
          </div>
          <div className="mt-3 space-y-2">
            {suggestions.map((item) => (
              <div
                key={item.channelId}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control border border-border/60 px-3 py-2 text-[12px]"
              >
                <span className="min-w-[120px] flex-1 truncate font-medium text-fg">
                  {item.name}
                </span>
                <span className="font-mono text-fg-tertiary">
                  {t('channels.suggestions.weight', {
                    from: item.currentWeight,
                    to: item.suggestedWeight,
                  })}
                </span>
                <span className="text-fg-tertiary">{item.reason}</span>
                <span className="ml-auto font-mono text-[11px] text-fg-tertiary">
                  {t('channels.suggestions.stats', {
                    requests: item.requests,
                    error: item.errorRate.toFixed(1),
                    latency: item.avgLatencyMs,
                  })}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t('channels.table.channel')}</TableHead>
              <TableHead>{t('channels.table.type')}</TableHead>
              <TableHead>{t('channels.table.models')}</TableHead>
              <TableHead>{t('channels.table.weight')}</TableHead>
              <TableHead>{t('channels.table.health')}</TableHead>
              <TableHead>{t('channels.table.latency')}</TableHead>
              <TableHead>{t('channels.table.todayRequests')}</TableHead>
              <TableHead>{t('channels.table.enabled')}</TableHead>
              <TableHead className="text-right">{t('channels.table.actions')}</TableHead>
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
                    ? t('channels.loading')
                    : channelsQuery.isError
                      ? errorMessage(channelsQuery.error)
                      : t('channels.empty')}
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
                            {t('channels.badge.removed')}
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
                      {t(typeLabelKeys[channel.type])}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-[12px]">
                    {t('channels.modelCount', { count: channel.models.length })}
                  </TableCell>
                  <TableCell className="font-mono text-[12px] tabular">
                    <span className="text-fg">{channel.weight}</span>
                    <span className="text-fg-tertiary"> / {channel.priority}</span>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span className="inline-flex items-center gap-1.5 text-[12px]">
                        <StatusDot tone={health.tone} />
                        {t(`channels.health.${channel.health}`)}
                      </span>
                      <span className="mt-0.5 font-mono text-[10px] text-fg-tertiary">
                        {t('channels.errorRate', {
                          rate: channel.errorRate.toFixed(1),
                        })}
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
                      aria-label={t('channels.aria.enable')}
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
                        {testing ? t('channels.test.testing') : t('channels.test.test')}
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('channels.aria.actions')}
                          >
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => openEdit(channel)}>
                            {t('channels.actions.edit')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() =>
                              toast(t('channels.actions.weightToast'))
                            }
                          >
                            {t('channels.actions.weightToast')}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-danger focus:bg-danger-subtle focus:text-danger"
                            onSelect={() => setDeleteTarget(channel)}
                          >
                            <Trash2 />
                            {t('channels.actions.delete')}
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
            <DialogTitle>{t('channels.delete.title')}</DialogTitle>
            <DialogDescription>
              {t('channels.delete.description', { name: deleteTarget?.name })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              {t('channels.delete.cancel')}
            </Button>
            <Button
              variant="danger-solid"
              onClick={() => void removeChannel()}
              disabled={deleting}
            >
              {deleting ? t('channels.delete.deleting') : t('channels.delete.confirm')}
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
  const { t } = useTranslation('admin')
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
    if (!channel) {
      setSelectedModels(typeDefaults[next])
      if (!baseUrl.trim()) setBaseUrl(typeBaseUrls[next])
    }
  }

  function toggleModel(id: string) {
    setSelectedModels((list) =>
      list.includes(id) ? list.filter((m) => m !== id) : [...list, id],
    )
  }

  async function testConnection() {
    if (!onTest) {
      toast(t('channels.dialog.saveFirst'))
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
      setError(t('channels.dialog.nameRequired'))
      return
    }
    if (!baseUrl.trim()) {
      setError(t('channels.dialog.baseUrlRequired'))
      return
    }
    if (selectedModels.length === 0) {
      setError(t('channels.dialog.modelsRequired'))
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
          <DialogTitle>
            {channel
              ? t('channels.dialog.editTitle')
              : t('channels.dialog.createTitle')}
          </DialogTitle>
          <DialogDescription>
            {t('channels.dialog.description')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="channel-name">{t('channels.dialog.name')}</Label>
              <Input
                id="channel-name"
                className="mt-1.5"
                placeholder={t('channels.dialog.namePlaceholder')}
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  setError('')
                }}
                autoFocus
              />
            </div>
            <div>
              <Label>{t('channels.dialog.group')}</Label>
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
            <Label>{t('channels.dialog.protocol')}</Label>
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
                  {t(typeLabelKeys[option])}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="channel-url">{t('channels.dialog.baseUrl')}</Label>
              <Input
                id="channel-url"
                className="mt-1.5 font-mono text-[12.5px]"
                placeholder={
                  type === 'azure'
                    ? 'https://{resource}.openai.azure.com'
                    : typeBaseUrls[type]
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
              <Label htmlFor="channel-key">{t('channels.dialog.apiKey')}</Label>
              <Input
                id="channel-key"
                type="password"
                className="mt-1.5 font-mono text-[12.5px]"
                placeholder={
                  channel?.keyConfigured
                    ? t('channels.dialog.apiKeyConfigured')
                    : 'sk-…'
                }
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>{t('channels.dialog.models')}</Label>
              <span className="text-[11px] text-fg-tertiary">
                {t('channels.dialog.selectedCount', {
                  count: selectedModels.length,
                })}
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
              <Label htmlFor="channel-weight">{t('channels.dialog.weight')}</Label>
              <Input
                id="channel-weight"
                type="number"
                min={1}
                className="mt-1.5 font-mono tabular"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
              />
              <p className="mt-1 text-[10.5px] text-fg-tertiary">
                {t('channels.dialog.weightHint')}
              </p>
            </div>
            <div>
              <Label htmlFor="channel-priority">{t('channels.dialog.priority')}</Label>
              <Input
                id="channel-priority"
                type="number"
                min={0}
                className="mt-1.5 font-mono tabular"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              />
              <p className="mt-1 text-[10.5px] text-fg-tertiary">
                {t('channels.dialog.priorityHint')}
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
              {testing
                ? t('channels.dialog.testing')
                : t('channels.dialog.testConnection')}
            </Button>
            {testResult && (
              <span className="flex items-center gap-1.5 text-[11.5px]">
                <StatusDot tone={testResult.ok ? 'success' : 'danger'} />
                <span className={testResult.ok ? 'text-success' : 'text-danger'}>
                  {testResult.ok
                    ? t('channels.dialog.connectionOk')
                    : t('channels.dialog.connectionFailed')}
                </span>
                <span className="font-mono text-fg-tertiary">
                  · {testResult.latency}ms
                </span>
              </span>
            )}
            <span className="ml-auto text-[10.5px] text-fg-tertiary">
              {onTest
                ? t('channels.dialog.testHintSaved')
                : t('channels.dialog.testHintUnsaved')}
            </span>
          </div>

          {error && <p className="text-[12px] text-danger">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('channels.dialog.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void submit()}
            disabled={saving}
          >
            {saving
              ? t('channels.dialog.saving')
              : channel
                ? t('channels.dialog.saveChanges')
                : t('channels.dialog.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}