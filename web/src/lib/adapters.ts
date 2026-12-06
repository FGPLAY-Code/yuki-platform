import type {
  ApiKey,
  AuditLog,
  Channel,
  ChannelType,
  Health,
  PricingModel,
  ProfileUser,
  RedemptionBatch,
  TrendPoint,
  UsageLog,
  User,
  UserGroup,
} from '@/types/api'
import type {
  BackendAuditLog,
  BackendBatch,
  BackendChannel,
  BackendLog,
  BackendModelAvailability,
  BackendPricing,
  BackendTrendPoint,
  BackendUser,
} from '@/types/backend'
import { QUOTA_PER_USD } from './format'
import { modelMeta } from './model-meta'
import i18n from '@/i18n'

export function toUser(raw: BackendUser): User {
  const group: UserGroup = ['default', 'vip', 'test'].includes(raw.group)
    ? (raw.group as UserGroup)
    : 'default'
  return {
    id: raw.id,
    username: raw.username,
    email: raw.email ?? '',
    role: raw.role >= 10 ? 'admin' : 'user',
    group,
    quota: raw.quota,
    usedQuota: raw.usedQuota,
    status: raw.status === 1 ? 'active' : 'banned',
    createdAt: raw.createdAt,
    lastActiveAt: raw.lastLoginAt ?? raw.createdAt,
  }
}

export function toProfileUser(raw: BackendUser): ProfileUser {
  return {
    ...toUser(raw),
    email: raw.email ?? '',
    requestCount: raw.requestCount,
  }
}

export function toApiKey(raw: import('@/types/backend').BackendToken): ApiKey {
  const status =
    raw.status === 1
      ? 'active'
      : raw.status === 3 || raw.status === 4
        ? 'expired'
        : 'disabled'
  return {
    id: raw.id,
    name: raw.name,
    prefix: `${raw.keyPrefix}••••`,
    status,
    quotaLimit: raw.unlimitedQuota
      ? null
      : raw.remainQuota + raw.usedQuota,
    quotaUsed: raw.usedQuota,
    models: raw.modelLimits ?? null,
    ipLimit: raw.ipLimits?.length ? raw.ipLimits.join(', ') : null,
    lastUsedAt: raw.lastUsedAt ?? null,
    createdAt: raw.createdAt,
  }
}

const CHANNEL_TYPES: Record<number, ChannelType> = {
  1: 'openai',
  2: 'azure',
  3: 'claude',
  4: 'gemini',
  5: 'responses',
  8: 'custom',
}

export function toChannel(raw: BackendChannel): Channel {
  const health: Health =
    raw.status !== 1
      ? 'down'
      : raw.failCount > 0
        ? 'degraded'
        : 'healthy'
  return {
    id: raw.id,
    name: raw.name,
    type: CHANNEL_TYPES[raw.type] ?? 'custom',
    baseUrl: raw.baseUrl,
    models: raw.models ?? [],
    weight: raw.weight,
    priority: raw.priority,
    group: raw.groups?.[0] ?? 'default',
    health,
    latencyMs: raw.latencyMs ?? null,
    errorRate: raw.errorRate ?? 0,
    todayRequests: raw.todayRequests ?? 0,
    keyConfigured: raw.keyConfigured,
    enabled: raw.status === 1,
    groups: raw.groups ?? [],
    testModel: raw.testModel ?? '',
    autoBan: raw.autoBan,
    modelMapping: raw.modelMapping ?? null,
    rawStatus: raw.status,
  }
}

export function toUsageLog(raw: BackendLog): UsageLog {
  return {
    id: raw.id,
    requestId: raw.requestId,
    createdAt: raw.createdAt,
    model: raw.modelName,
    promptTokens: raw.promptTokens,
    completionTokens: raw.completionTokens,
    quota: raw.quota,
    channel: raw.channelName || '—',
    status: raw.status === 1 ? 'success' : 'error',
    latencyMs: raw.latencyMs,
    keyName: raw.tokenName || '—',
    ip: raw.ip,
  }
}

export function toPricingModel(
  raw: BackendPricing,
  availability?: BackendModelAvailability,
): PricingModel {
  const meta = modelMeta(raw.modelName)
  const channels = availability?.channels ?? 0
  const serviceStatus = raw.serviceStatus ?? (raw.enabled ? 'active' : 'maintenance')
  const health: Health = serviceStatus === 'active' ? 'healthy' : 'degraded'
  return {
    id: raw.modelName,
    name: meta.displayName,
    provider: meta.provider,
    category: meta.category,
    inputPrice: raw.modelRatio * 2,
    outputPrice:
      raw.quotaPerCall > 0 || meta.category === 'embedding'
        ? 0
        : raw.modelRatio * raw.completionRatio * 2,
    contextK: meta.contextK,
    ratio: raw.modelRatio,
    channels,
    health,
    serviceStatus,
    description: meta.description,
  }
}

export function toBatch(raw: BackendBatch): RedemptionBatch {
  return {
    id: raw.batchNo,
    batchNo: raw.batchNo,
    amount: raw.quota / QUOTA_PER_USD,
    count: raw.count,
    used: raw.used,
    status: raw.status,
    createdAt: raw.createdAt,
    expiresAt: raw.expiresAt ?? '',
    note: raw.note,
  }
}

export function toAuditLog(raw: BackendAuditLog): AuditLog {
  return {
    id: raw.id,
    actor: raw.actorName,
    action: raw.action,
    target: raw.target,
    detail: raw.detail,
    ip: raw.ip,
    createdAt: raw.createdAt,
  }
}

/** 后端趋势里的 spend 是 quota，这里转换成 USD 供图表使用。 */
export function toTrendUSD(
  points?: BackendTrendPoint[] | null,
): TrendPoint[] {
  return (points ?? []).map((point) => ({
    label: point.label,
    spend: point.spend / QUOTA_PER_USD,
    requests: point.requests,
  }))
}

export function toModelShareUSD(
  rows?: { name: string; quota: number }[] | null,
) {
  return (rows ?? []).map((row) => ({
    name: row.name || i18n.t('models.other'),
    amount: row.quota / QUOTA_PER_USD,
  }))
}