import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Eraser, Send, Square, Sparkles, User } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/page-header'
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
import { Switch } from '@/components/ui/switch'
import { endpoints } from '@/lib/api'
import { getAccessToken, refreshSession } from '@/lib/api-client'
import { cn } from '@/lib/utils'

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

interface Usage {
  prompt: number
  completion: number
}

export function PlaygroundPage() {
  const { t } = useTranslation('user')
  const queryClient = useQueryClient()
  const modelsQuery = useQuery({
    queryKey: ['user', 'models'],
    queryFn: endpoints.myModels,
    staleTime: 60_000,
  })
  const models = modelsQuery.data?.items ?? []

  const [model, setModel] = useState('')
  const [system, setSystem] = useState('')
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [temperature, setTemperature] = useState('0.7')
  const [maxTokens, setMaxTokens] = useState('1024')
  const [stream, setStream] = useState(true)
  const [sending, setSending] = useState(false)
  const [usage, setUsage] = useState<Usage | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const activeModel = model || models[0]?.name || ''

  function scrollToBottom() {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
    })
  }

  async function send() {
    const text = input.trim()
    if (!text || sending || !activeModel) return
    const history: ChatMessage[] = [...messages, { role: 'user', content: text }]
    setMessages([...history, { role: 'assistant', content: '' }])
    setInput('')
    setSending(true)
    setUsage(null)
    scrollToBottom()

    const payload = {
      model: activeModel,
      messages: [
        ...(system.trim() ? [{ role: 'system', content: system.trim() }] : []),
        ...history.map((m) => ({ role: m.role, content: m.content })),
      ],
      temperature: Number(temperature) || 0.7,
      max_tokens: Number(maxTokens) || 1024,
      stream,
    }

    const controller = new AbortController()
    abortRef.current = controller
    try {
      let response = await post(payload, controller.signal)
      if (response.status === 401 && (await refreshSession())) {
        response = await post(payload, controller.signal)
      }
      if (!response.ok) {
        const error = (await response.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null
        throw new Error(error?.error?.message || `HTTP ${response.status}`)
      }

      if (!stream) {
        const data = (await response.json()) as {
          choices?: { message?: { content?: string } }[]
          usage?: { prompt_tokens?: number; completion_tokens?: number }
        }
        const content = data.choices?.[0]?.message?.content ?? ''
        setMessages((list) => replaceLast(list, content))
        setUsage({
          prompt: data.usage?.prompt_tokens ?? 0,
          completion: data.usage?.completion_tokens ?? 0,
        })
      } else {
        await readStream(response, (delta) => {
          setMessages((list) => appendLast(list, delta))
          scrollToBottom()
        }, setUsage)
      }
      toast.success(t('playground.toast.done'))
      void queryClient.invalidateQueries({ queryKey: ['self'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['logs'] })
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        toast(t('playground.toast.stopped'))
      } else {
        toast.error((error as Error).message)
        setMessages((list) => list.slice(0, -1))
      }
    } finally {
      setSending(false)
      abortRef.current = null
      scrollToBottom()
    }
  }

  function stop() {
    abortRef.current?.abort()
  }

  function clear() {
    setMessages([])
    setUsage(null)
  }

  return (
    <>
      <PageHeader
        title={t('playground.title')}
        description={t('playground.description')}
        eyebrow={
          <span className="flex items-center gap-1.5">
            <Sparkles className="size-3.5" />
            {t('playground.eyebrow')}
          </span>
        }
        actions={
          <Button variant="secondary" size="sm" onClick={clear} disabled={sending || messages.length === 0}>
            <Eraser />
            {t('playground.clear')}
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="flex min-h-[560px] flex-col overflow-hidden">
          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-5">
            {messages.length === 0 && (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center gap-3 text-center">
                <span className="flex size-12 items-center justify-center rounded-full bg-primary-subtle text-primary">
                  <Sparkles className="size-5" />
                </span>
                <div>
                  <p className="text-[14px] font-medium text-fg">{t('playground.empty.title')}</p>
                  <p className="mt-1 text-[12px] text-fg-tertiary">{t('playground.empty.description')}</p>
                </div>
              </div>
            )}
            {messages.map((message, index) => (
              <div
                key={index}
                className={cn('flex gap-3', message.role === 'user' ? 'justify-end' : 'justify-start')}
              >
                {message.role === 'assistant' && (
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-primary">
                    <Bot className="size-4" />
                  </span>
                )}
                <div
                  className={cn(
                    'max-w-[78%] whitespace-pre-wrap rounded-card px-3.5 py-2.5 text-[13px] leading-relaxed',
                    message.role === 'user'
                      ? 'bg-primary/15 text-fg'
                      : 'border border-border/70 bg-bg-elevated text-fg-secondary',
                  )}
                >
                  {message.content || (sending && index === messages.length - 1 ? '…' : '')}
                </div>
                {message.role === 'user' && (
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-fg-secondary">
                    <User className="size-4" />
                  </span>
                )}
              </div>
            ))}
          </div>

          <div className="border-t border-border/70 p-4">
            <Textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault()
                  void send()
                }
              }}
              placeholder={t('playground.inputPlaceholder')}
              rows={3}
              className="resize-none"
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-[11px] text-fg-tertiary">
                {usage
                  ? t('playground.usage', {
                      prompt: usage.prompt,
                      completion: usage.completion,
                    })
                  : t('playground.sendHint')}
              </span>
              <div className="flex items-center gap-2">
                {sending && (
                  <Button variant="secondary" size="sm" onClick={stop}>
                    <Square />
                    {t('playground.stop')}
                  </Button>
                )}
                <Button size="sm" onClick={() => void send()} disabled={sending || !input.trim() || !activeModel}>
                  <Send />
                  {t('playground.send')}
                </Button>
              </div>
            </div>
          </div>
        </Card>

        <Card className="h-fit space-y-4 p-5">
          <div>
            <Label>{t('playground.model')}</Label>
            <Select value={activeModel} onValueChange={setModel}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder={t('playground.modelPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {models.map((item) => (
                  <SelectItem key={item.name} value={item.name}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label>{t('playground.system')}</Label>
            <Textarea
              value={system}
              onChange={(event) => setSystem(event.target.value)}
              placeholder={t('playground.systemPlaceholder')}
              rows={3}
              className="mt-1.5 resize-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>{t('playground.temperature')}</Label>
              <Input
                value={temperature}
                onChange={(event) => setTemperature(event.target.value)}
                inputMode="decimal"
                className="mt-1.5"
              />
            </div>
            <div>
              <Label>{t('playground.maxTokens')}</Label>
              <Input
                value={maxTokens}
                onChange={(event) => setMaxTokens(event.target.value)}
                inputMode="numeric"
                className="mt-1.5"
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-control border border-border/70 px-3 py-2.5">
            <div>
              <div className="text-[12.5px] text-fg">{t('playground.stream')}</div>
              <div className="text-[11px] text-fg-tertiary">{t('playground.streamHint')}</div>
            </div>
            <Switch checked={stream} onCheckedChange={setStream} />
          </div>

          <div className="rounded-control bg-white/[0.03] p-3 text-[11.5px] leading-relaxed text-fg-tertiary">
            <Badge variant="outline" size="sm">
              {t('playground.billing')}
            </Badge>
            <p className="mt-2">{t('playground.billingHint')}</p>
          </div>
        </Card>
      </div>
    </>
  )
}

async function post(payload: unknown, signal: AbortSignal) {
  return fetch('/api/user/playground/chat', {
    method: 'POST',
    credentials: 'include',
    signal,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${getAccessToken() ?? ''}`,
    },
    body: JSON.stringify(payload),
  })
}

function appendLast(list: ChatMessage[], delta: string): ChatMessage[] {
  if (list.length === 0) return list
  const next = [...list]
  const last = next[next.length - 1]
  next[next.length - 1] = { ...last, content: last.content + delta }
  return next
}

function replaceLast(list: ChatMessage[], content: string): ChatMessage[] {
  if (list.length === 0) return list
  const next = [...list]
  next[next.length - 1] = { ...next[next.length - 1], content }
  return next
}

async function readStream(
  response: Response,
  onDelta: (delta: string) => void,
  onUsage: (usage: Usage) => void,
) {
  if (!response.body) throw new Error('stream body unavailable')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let index = buffer.indexOf('\n\n')
    while (index >= 0) {
      const event = buffer.slice(0, index)
      buffer = buffer.slice(index + 2)
      for (const line of event.split('\n')) {
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload || payload === '[DONE]') continue
        try {
          const chunk = JSON.parse(payload) as {
            choices?: { delta?: { content?: string } }[]
            usage?: { prompt_tokens?: number; completion_tokens?: number }
          }
          const delta = chunk.choices?.[0]?.delta?.content
          if (delta) onDelta(delta)
          if (chunk.usage) {
            onUsage({
              prompt: chunk.usage.prompt_tokens ?? 0,
              completion: chunk.usage.completion_tokens ?? 0,
            })
          }
        } catch {
          // 忽略非 JSON 的心跳/注释
        }
      }
      index = buffer.indexOf('\n\n')
    }
  }
}