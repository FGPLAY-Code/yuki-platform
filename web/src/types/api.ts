/* 后端 DTO 的前端镜像（M1 手写，M2 评估 OpenAPI 生成） */

export type Role = 'user' | 'admin'
export type UserStatus = 'active' | 'banned'
export type UserGroup = 'default' | 'vip' | 'test'

export interface User {
  id: number
  username: string
  email: string
  role: Role
  group: UserGroup
  quota: number
  usedQuota: number
  status: UserStatus
  createdAt: string
  lastActiveAt: string
}

/** 控制台“我的资料”额外需要的字段。 */
export interface ProfileUser extends User {
  requestCount: number
}

export type KeyStatus = 'active' | 'disabled' | 'expired'

export interface ApiKey {
  id: number
  name: string
  prefix: string
  status: KeyStatus
  quotaLimit: number | null
  quotaUsed: number
  models: string[] | null
  ipLimit: string | null
  lastUsedAt: string | null
  createdAt: string
}

export type LogStatus = 'success' | 'error' | 'timeout'

export interface UsageLog {
  id: number
  requestId: string
  createdAt: string
  model: string
  promptTokens: number
  completionTokens: number
  quota: number
  channel: string
  status: LogStatus
  latencyMs: number
  keyName: string
  ip: string
}

/** 模型开发商（不是供给渠道）。 */
export type Provider =
  | 'OpenAI'
  | 'Anthropic'
  | 'Google'
  | 'DeepSeek'
  | 'Zhipu'
  | 'Moonshot'
  | 'MiniMax'
  | 'Alibaba'
  | 'SenseNova'
  | 'iFlytek'
  | 'StepFun'
export type ModelCategory = 'chat' | 'vision' | 'embedding'
export type Health = 'healthy' | 'degraded' | 'down'
/** 对外只暴露 active / maintenance，内部三种状态不下发。 */
export type ServiceStatus = 'active' | 'maintenance'

export interface PricingModel {
  id: string
  name: string
  provider: Provider
  category: ModelCategory
  /** USD / 1M tokens */
  inputPrice: number
  outputPrice: number
  contextK: number
  ratio: number
  channels: number
  health: Health
  serviceStatus: ServiceStatus
  description: string
}

export type ChannelType =
  | 'openai'
  | 'azure'
  | 'claude'
  | 'gemini'
  | 'responses'
  | 'custom'

export interface Channel {
  id: number
  name: string
  type: ChannelType
  baseUrl: string
  models: string[]
  weight: number
  priority: number
  group: string
  health: Health
  latencyMs: number | null
  errorRate: number
  todayRequests: number
  keyConfigured: boolean
  enabled: boolean
  /** 编辑渠道时回传后端的原始字段 */
  groups?: string[]
  testModel?: string
  autoBan?: boolean
  modelMapping?: Record<string, string> | null
  rawStatus?: number
}

export interface RedemptionBatch {
  id: number | string
  batchNo: string
  amount: number
  count: number
  used: number
  status: 'active' | 'void'
  createdAt: string
  expiresAt: string
  note: string
}

export interface AuditLog {
  id: number
  actor: string
  action: string
  target: string
  detail: string
  ip: string
  createdAt: string
}

export interface Alert {
  id: number
  level: 'warning' | 'danger' | 'info'
  title: string
  detail: string
  time: string
}

export interface TrendPoint {
  label: string
  spend: number
  requests: number
}