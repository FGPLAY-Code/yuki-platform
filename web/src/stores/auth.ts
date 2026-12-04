import { create } from 'zustand'
import { endpoints } from '@/lib/api'
import {
  clearAccessToken,
  refreshSession,
  setAccessToken,
} from '@/lib/api-client'
import { toUser } from '@/lib/adapters'
import type { User } from '@/types/api'
import type { BackendUser } from '@/types/backend'

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous'

interface AuthState {
  user: User | null
  status: AuthStatus
  login: (account: string, password: string) => Promise<User>
  register: (input: {
    username: string
    email: string
    password: string
  }) => Promise<User>
  logout: () => Promise<void>
  bootstrap: () => Promise<void>
  refreshSelf: () => Promise<void>
  applyUser: (user: BackendUser) => void
  setAnonymous: () => void
}

let bootstrapPromise: Promise<void> | null = null

export const useAuthStore = create<AuthState>()((set, get) => ({
  user: null,
  status: 'loading',

  applyUser: (user) => set({ user: toUser(user), status: 'authenticated' }),

  setAnonymous: () => {
    clearAccessToken()
    set({ user: null, status: 'anonymous' })
  },

  login: async (account, password) => {
    const payload = await endpoints.login(account, password)
    setAccessToken(payload.accessToken)
    const user = toUser(payload.user)
    set({ user, status: 'authenticated' })
    return user
  },

  register: async (input) => {
    const payload = await endpoints.register(input)
    setAccessToken(payload.accessToken)
    const user = toUser(payload.user)
    set({ user, status: 'authenticated' })
    return user
  },

  logout: async () => {
    try {
      await endpoints.logout()
    } catch {
      // 令牌过期也要清本地状态
    }
    clearAccessToken()
    set({ user: null, status: 'anonymous' })
  },

  bootstrap: () => {
    if (bootstrapPromise) return bootstrapPromise
    if (get().status === 'authenticated') {
      bootstrapPromise = Promise.resolve()
      return bootstrapPromise
    }
    bootstrapPromise = (async () => {
      const payload = await refreshSession()
      if (payload) {
        set({ user: toUser(payload.user), status: 'authenticated' })
      } else {
        set({ user: null, status: 'anonymous' })
      }
    })()
    return bootstrapPromise
  },

  refreshSelf: async () => {
    if (get().status !== 'authenticated') return
    try {
      const user = await endpoints.self()
      set({ user: toUser(user) })
    } catch {
      // 401 已由 api-client 统一处理
    }
  },
}))