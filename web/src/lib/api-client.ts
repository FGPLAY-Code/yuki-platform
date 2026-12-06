import ky, { HTTPError, type Options } from 'ky'
import i18n from '@/i18n'

/** 统一错误信封：{ error: { message, code } } */
export class ApiError extends Error {
  code: string
  status: number

  constructor(message: string, code: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

let accessToken: string | null = null
let refreshPromise: Promise<unknown> | null = null

export function setAccessToken(token: string | null) {
  accessToken = token
}

export function getAccessToken() {
  return accessToken
}

export function clearAccessToken() {
  accessToken = null
}

/** 统一 ky 实例：/api 前缀、携带 refresh cookie、自动注入 access token。 */
export const api = ky.create({
  prefix: '/api',
  credentials: 'include',
  timeout: 60_000,
  hooks: {
    beforeRequest: [
      ({ request }) => {
        if (accessToken) {
          request.headers.set('Authorization', `Bearer ${accessToken}`)
        }
      },
    ],
  },
})

/** 静默刷新：并发调用共享同一个 Promise；失败时通知上层登出。 */
export function refreshSession(): Promise<{
  accessToken: string
  user: import('@/types/backend').BackendUser
} | null> {
  if (!refreshPromise) {
    refreshPromise = doRefresh().finally(() => {
      refreshPromise = null
    })
  }
  return refreshPromise as Promise<{
    accessToken: string
    user: import('@/types/backend').BackendUser
  } | null>
}

async function doRefresh() {
  let response: Response
  try {
    response = await fetch('/api/user/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
    })
  } catch {
    // 网络瞬断不是会话过期：不清 token、不广播登出，交给调用方按原错误提示。
    return null
  }
  if (!response.ok) {
    // 只有明确的 401/403 才判定会话失效，5xx 只当作这一次请求失败。
    if (response.status === 401 || response.status === 403) {
      clearAccessToken()
      notifySessionExpired()
    }
    return null
  }
  const payload = (await response.json()) as {
    accessToken: string
    user: import('@/types/backend').BackendUser
  }
  setAccessToken(payload.accessToken)
  return payload
}

function notifySessionExpired() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('yuki:session-expired'))
  }
}

const NON_REFRESHABLE = ['user/login', 'user/register', 'user/refresh']

/** 统一请求：401 时尝试静默刷新并重放一次，其余错误转换为 ApiError。 */
export async function request<T>(
  path: string,
  options?: Options,
): Promise<T> {
  try {
    const response = await api(path, options)
    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  } catch (error) {
    if (
      error instanceof HTTPError &&
      error.response.status === 401 &&
      !NON_REFRESHABLE.some((part) => path.includes(part))
    ) {
      const refreshed = await refreshSession()
      if (refreshed) {
        try {
          const retry = await api(path, options)
          if (retry.status === 204) return undefined as T
          return (await retry.json()) as T
        } catch (retryError) {
          throw await toApiError(retryError)
        }
      }
    }
    throw await toApiError(error)
  }
}

async function toApiError(error: unknown): Promise<Error> {
  if (error instanceof ApiError) return error
  if (error instanceof HTTPError) {
    let body: { error?: { message?: string; code?: string } } | null = null
    try {
      body = (await error.response.clone().json()) as {
        error?: { message?: string; code?: string }
      }
    } catch {
      body = null
    }
    return new ApiError(
      body?.error?.message ?? i18n.t('errors.requestFailed'),
      body?.error?.code ?? 'UNKNOWN',
      error.response.status,
    )
  }
  if (error instanceof Error) {
    return new Error(error.message || i18n.t('errors.network'))
  }
  return new Error(i18n.t('errors.network'))
}

export function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : i18n.t('errors.requestFailed')
}