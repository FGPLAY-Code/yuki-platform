import { request } from './api-client'
import type {
  AuthPayload,
  BackendAuditLog,
  BackendBatch,
  BackendAdminPricing,
  BackendChannel,
  BackendDashboard,
  BackendChannelSuggestion,
  BackendLog,
  BackendMargin,
  BackendModelAvailability,
  BackendModelProbe,
  BackendPlanStatus,
  BackendPricing,
  BackendPublicSettings,
  BackendRedemption,
  BackendStats,
  BackendToken,
  BackendUser,
  ChannelPayload,
  CreateTokenPayload,
  GenerateRedemptionPayload,
  GeneratedBatch,
  Paginated,
  TestChannelResult,
  UpdateTokenPayload,
  UpdateUserPayload,
} from '@/types/backend'

type Params = Record<string, string | number | undefined | null>

function withQuery(path: string, params?: Params) {
  if (!params) return path
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const qs = search.toString()
  return qs ? `${path}?${qs}` : path
}

export const endpoints = {
  // ── 公共 ──────────────────────────────────────────────
  publicSettings: () => request<BackendPublicSettings>('/settings/public'),
  publicPricing: () =>
    request<{ items: BackendPricing[] }>('/pricing'),

  // ── 认证 ──────────────────────────────────────────────
  login: (account: string, password: string) =>
    request<AuthPayload>('/user/login', {
      method: 'POST',
      json: { account, password },
    }),
  register: (input: { username: string; email: string; password: string }) =>
    request<AuthPayload>('/user/register', { method: 'POST', json: input }),
  logout: () => request<void>('/user/logout', { method: 'POST' }),

  // ── 用户 ──────────────────────────────────────────────
  self: () => request<BackendUser>('/user/self'),
  updateSelf: (input: {
    username?: string
    email?: string
    currentPassword?: string
    newPassword?: string
  }) => request<BackendUser>('/user/self', { method: 'PUT', json: input }),
  dashboard: () => request<BackendDashboard>('/user/dashboard'),
  plan: () => request<BackendPlanStatus>('/user/plan'),
  myModels: () =>
    request<{ items: BackendModelAvailability[] }>('/user/models'),
  logs: (params?: {
    page?: number
    pageSize?: number
    model?: string
    status?: number
    requestId?: string
    type?: number
    from?: string
    to?: string
  }) => request<Paginated<BackendLog>>(withQuery('/user/log', params)),
  redeem: (code: string) =>
    request<{ quota: number; balance: number }>('/user/redemption', {
      method: 'POST',
      json: { code },
    }),
  myRedemptions: () =>
    request<{ items: BackendRedemption[] }>('/user/redemption'),

  listTokens: () => request<{ items: BackendToken[] }>('/user/token'),
  createToken: (input: CreateTokenPayload) =>
    request<{ key: string; token: BackendToken }>('/user/token', {
      method: 'POST',
      json: input,
    }),
  updateToken: (id: number, input: UpdateTokenPayload) =>
    request<BackendToken>(`/user/token/${id}`, { method: 'PUT', json: input }),
  deleteToken: (id: number) =>
    request<void>(`/user/token/${id}`, { method: 'DELETE' }),

  // ── 管理 ──────────────────────────────────────────────
  adminUsers: (params?: {
    q?: string
    group?: string
    status?: number
    page?: number
    pageSize?: number
  }) => request<Paginated<BackendUser>>(withQuery('/admin/user', params)),
  adminUpdateUser: (id: number, input: UpdateUserPayload) =>
    request<BackendUser>(`/admin/user/${id}`, {
      method: 'PUT',
      json: input,
    }),
  adminDeleteUser: (id: number) =>
    request<void>(`/admin/user/${id}`, { method: 'DELETE' }),

  adminChannels: () =>
    request<{ items: BackendChannel[] }>('/admin/channel'),
  adminChannelSuggestions: () =>
    request<{ items: BackendChannelSuggestion[] }>(
      '/admin/channel/suggestions',
    ),
  adminApplyChannelSuggestions: () =>
    request<{ applied: number }>('/admin/channel/suggestions/apply', {
      method: 'POST',
    }),
  adminCreateChannel: (input: ChannelPayload) =>
    request<BackendChannel>('/admin/channel', { method: 'POST', json: input }),
  adminUpdateChannel: (id: number, input: ChannelPayload) =>
    request<BackendChannel>(`/admin/channel/${id}`, {
      method: 'PUT',
      json: input,
    }),
  adminDeleteChannel: (id: number) =>
    request<void>(`/admin/channel/${id}`, { method: 'DELETE' }),
  adminSetChannelStatus: (id: number, status: number) =>
    request<void>(`/admin/channel/${id}/status`, {
      method: 'PUT',
      json: { status },
    }),
  adminTestChannel: (id: number) =>
    request<TestChannelResult>(`/admin/channel/${id}/test`, {
      method: 'POST',
    }),

  adminPricing: () =>
    request<{ items: BackendAdminPricing[] }>('/admin/pricing'),
  adminUpdatePricing: (
    modelName: string,
    input: {
      modelRatio: number
      completionRatio: number
      quotaPerCall: number
      enabled: boolean
      status: number
      costModelRatio: number | null
      costCompletionRatio: number | null
    },
  ) =>
    request<BackendAdminPricing>('/admin/pricing', {
      method: 'POST',
      json: { modelName, ...input },
    }),
  adminProbeModel: (modelName: string) =>
    request<BackendModelProbe>('/admin/model/probe', {
      method: 'POST',
      json: { modelName },
    }),
  adminDeletePricing: (modelName: string) =>
    request<void>(`/admin/pricing?model=${encodeURIComponent(modelName)}`, {
      method: 'DELETE',
    }),

  adminGenerateRedemptions: (input: GenerateRedemptionPayload) =>
    request<GeneratedBatch>('/admin/redemption', {
      method: 'POST',
      json: input,
    }),
  adminRedemptionBatches: () =>
    request<{ items: BackendBatch[] }>('/admin/redemption/batches'),
  adminVoidBatch: (batchNo: string) =>
    request<{ voided: number }>(
      `/admin/redemption/batch/${encodeURIComponent(batchNo)}/void`,
      { method: 'POST' },
    ),
  adminVoidRedemption: (id: number) =>
    request<void>(`/admin/redemption/${id}/void`, { method: 'PUT' }),

  adminLogs: (params?: {
    page?: number
    pageSize?: number
    type?: number
    model?: string
    status?: number
    userId?: number
    requestId?: string
  }) => request<Paginated<BackendLog>>(withQuery('/admin/log', params)),
  adminAuditLogs: (params?: { page?: number; pageSize?: number; q?: string }) =>
    request<Paginated<BackendAuditLog>>(withQuery('/admin/audit', params)),

  adminStats: () => request<BackendStats>('/admin/stats'),
  adminMargin: (days = 30) =>
    request<BackendMargin>(withQuery('/admin/stats/margin', { days })),
  adminSettings: () => request<Record<string, string>>('/admin/settings'),
  adminUpdateSettings: (updates: Record<string, string>) =>
    request<Record<string, string>>('/admin/settings', {
      method: 'PUT',
      json: updates,
    }),
}