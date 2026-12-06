/* 后端 DTO（字段与 server/internal/model、controller 返回值一致） */

export interface BackendUser {
  id: number
  username: string
  email?: string | null
  role: number
  status: number
  quota: number
  usedQuota: number
  requestCount: number
  group: string
  createdAt: string
  lastLoginAt?: string | null
}

export interface BackendToken {
  id: number
  userId: number
  name: string
  keyPrefix: string
  remainQuota: number
  unlimitedQuota: boolean
  usedQuota: number
  modelLimits: string[] | null
  ipLimits: string[] | null
  expiredAt?: string | null
  status: number
  lastUsedAt?: string | null
  createdAt: string
}

export interface BackendChannel {
  id: number
  type: number
  name: string
  baseUrl: string
  models: string[]
  modelMapping?: Record<string, string> | null
  groups: string[]
  weight: number
  priority: number
  status: number
  testModel: string
  autoBan: boolean
  failCount: number
  lastFailAt?: string | null
  lastTestAt?: string | null
  createdAt: string
  updatedAt: string
  keyConfigured: boolean
  todayRequests: number
  errorRate: number
  latencyMs?: number | null
}

export interface BackendLog {
  id: number
  type: number
  userId: number
  tokenId: number
  channelId: number
  modelName: string
  promptTokens: number
  completionTokens: number
  quota: number
  content: string
  requestId: string
  ip: string
  status: number
  latencyMs: number
  createdAt: string
  tokenName?: string
  channelName?: string
  userName?: string
}

export interface BackendPricing {
  modelName: string
  modelRatio: number
  completionRatio: number
  quotaPerCall: number
  enabled: boolean
  /** 公开接口只返回 active / maintenance */
  serviceStatus?: 'active' | 'maintenance'
  updatedAt: string
}

/** 管理端计价多出上游成本与内部状态字段，公开定价接口永远不返回它们。 */
export interface BackendAdminPricing extends BackendPricing {
  /** 1=已上架 2=暂停服务 3=已下架（仅后台可见） */
  status: number
  /** null = 成本未知；0 = 上游免费 */
  costModelRatio: number | null
  costCompletionRatio: number | null
}

export interface BackendMarginModel {
  modelName: string
  requests: number
  successRequests: number
  revenue: number
  cost: number
  margin: number
  marginRate: number
  unpricedRequests: number
  unpricedRevenue: number
  costConfigured: boolean
}

export interface BackendMargin {
  days: number
  requests: number
  successRequests: number
  pricedRequests: number
  revenue: number
  cost: number
  margin: number
  marginRate: number
  unpricedRequests: number
  unpricedRevenue: number
  models: BackendMarginModel[]
}

export interface BackendModelProbe {
  modelName: string
  ok: boolean
  status: number
  changed: boolean
  channelId?: number
  latencyMs: number
  message: string
  checkedAt: string
}

export interface BackendModelAvailability {
  name: string
  channels: number
}

export interface BackendBatch {
  batchNo: string
  quota: number
  count: number
  used: number
  voided: number
  status: 'active' | 'void'
  note: string
  createdAt: string
  expiresAt?: string | null
}

export interface BackendRedemption {
  id: number
  quota: number
  status: number
  userId?: number | null
  batchNo: string
  note: string
  expiresAt?: string | null
  redeemedAt?: string | null
  createdAt: string
}

export interface BackendTrendPoint {
  label: string
  spend: number
  requests: number
}

export interface BackendModelShare {
  name: string
  quota: number
}

export interface BackendAlert {
  level: 'warning' | 'danger' | 'info'
  title: string
  detail: string
  time: string
}

export interface BackendTokenShare {
  tokenId: number
  name: string
  spend: number
  requests: number
}

export interface BackendDashboard {
  balance: number
  todaySpend: number
  todayRequests: number
  monthRequests: number
  totalTokens: number
  successRate: number
  avgLatencyMs: number
  trend: BackendTrendPoint[]
  modelShare: BackendModelShare[]
  tokenShare: BackendTokenShare[]
  recentLogs: BackendLog[]
}

/** Tide Plan 每日免费额度状态（按 UTC 自然日重置）。 */
export interface BackendPlanStatus {
  modelName: string
  dailyTokens: number
  usedTokens: number
  remainingTokens: number
  resetAt: string
}

export interface BackendChannelSuggestion {
  channelId: number
  name: string
  currentWeight: number
  suggestedWeight: number
  requests: number
  errorRate: number
  avgLatencyMs: number
  reason: string
}

export interface BackendStats {
  users: number
  todaySpend: number
  todayRequests: number
  activeUsers: number
  channels: number
  healthyChannels: number
  trend: BackendTrendPoint[]
  modelShare: BackendModelShare[]
  alerts: BackendAlert[]
}

export interface BackendAuditLog {
  id: number
  actorId: number
  actorName: string
  action: string
  target: string
  detail: string
  ip: string
  createdAt: string
}

export interface BackendPublicSettings {
  siteName: string
  announcement: string
  registerEnabled: boolean
  maintenanceMode: boolean
  quotaPerUnit: number
}

export interface AuthPayload {
  accessToken: string
  expiresIn: number
  user: BackendUser
}

export interface Paginated<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface ChannelPayload {
  name: string
  type: number
  baseUrl: string
  apiKey: string
  models: string[]
  modelMapping?: Record<string, string> | null
  groups: string[]
  weight: number
  priority: number
  status?: number
  testModel?: string
  autoBan?: boolean
}

export interface CreateTokenPayload {
  name: string
  unlimitedQuota: boolean
  remainQuota: number
  modelLimits: string[] | null
  ipLimits: string[] | null
  expiredAt: string | null
}

export interface UpdateTokenPayload {
  name?: string
  status?: number
  unlimitedQuota?: boolean
  remainQuota?: number
  modelLimits?: string[] | null
  ipLimits?: string[] | null
  expiredAt?: string | null
  clearExpiry?: boolean
}

export interface UpdateUserPayload {
  deltaQuota?: number
  status?: number
  group?: string
  role?: number
  note?: string
}

export interface GenerateRedemptionPayload {
  amountUsd: number
  count: number
  expiresInDays: number
  note: string
}

export interface GeneratedBatch {
  batchNo: string
  quota: number
  count: number
  codes: string[]
  note: string
  expiresAt: string
}

export interface TestChannelResult {
  ok: boolean
  latencyMs: number
  status: number
  message: string
}