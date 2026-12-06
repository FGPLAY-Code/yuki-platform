import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { getAccessToken, refreshSession } from '@/lib/api-client'

interface ConsoleEvent {
  type?: string
  level?: 'info' | 'warning' | 'danger'
  title?: string
  detail?: string
}

/**
 * 订阅控制台 SSE 事件：管理员收到渠道自动禁用/恢复通知。
 * EventSource 无法携带 Authorization，所以用 fetch 读流，401 时静默刷新后重连。
 */
export function useEventStream(enabled: boolean) {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let retry = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let closed = false

    async function connect() {
      if (closed) return
      try {
        let response = await fetch('/api/user/events', {
          headers: { authorization: `Bearer ${getAccessToken() ?? ''}` },
          signal: controller.signal,
        })
        if (response.status === 401 && (await refreshSession())) {
          response = await fetch('/api/user/events', {
            headers: { authorization: `Bearer ${getAccessToken() ?? ''}` },
            signal: controller.signal,
          })
        }
        if (!response.ok || !response.body) {
          throw new Error(`event stream ${response.status}`)
        }
        retry = 0
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done || closed) break
          buffer += decoder.decode(value, { stream: true })
          let index = buffer.indexOf('\n\n')
          while (index >= 0) {
            const frame = buffer.slice(0, index)
            buffer = buffer.slice(index + 2)
            for (const line of frame.split('\n')) {
              if (!line.startsWith('data:')) continue
              const payload = line.slice(5).trim()
              if (!payload) continue
              try {
                handleEvent(JSON.parse(payload) as ConsoleEvent, queryClient)
              } catch {
                // 非 JSON 数据忽略
              }
            }
            index = buffer.indexOf('\n\n')
          }
        }
      } catch {
        if (closed || controller.signal.aborted) return
      }
      if (closed) return
      const delay = Math.min(30_000, 1_000 * 2 ** retry++)
      timer = setTimeout(connect, delay)
    }

    void connect()
    return () => {
      closed = true
      controller.abort()
      if (timer) clearTimeout(timer)
    }
  }, [enabled, queryClient])
}

function handleEvent(
  event: ConsoleEvent,
  queryClient: ReturnType<typeof useQueryClient>,
) {
  if ((event.type !== 'channel' && event.type !== 'model') || !event.title) return
  const message = event.detail ? `${event.title}：${event.detail}` : event.title
  if (event.level === 'danger') toast.error(message)
  else if (event.level === 'warning') toast.warning(message)
  else toast.info(message)
  void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] })
  void queryClient.invalidateQueries({ queryKey: ['admin', 'channels'] })
  if (event.type === 'model') {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'pricing'] })
    void queryClient.invalidateQueries({ queryKey: ['pricing', 'public'] })
  }
}