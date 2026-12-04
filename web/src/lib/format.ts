/** quota int64 → 展示值。1 USD = 500,000 quota，全站唯一换算入口。 */
export const QUOTA_PER_USD = 500_000

const usdFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const numberFormatter = new Intl.NumberFormat('zh-CN')

/** quota → "$12.45"（美元锚定，不随语言变化）。极小金额保留 4 位小数。 */
export function formatQuota(quota: number) {
  const usd = quota / QUOTA_PER_USD
  if (usd === 0) return '$0.00'
  if (Math.abs(usd) < 0.01) {
    return `$${usd.toFixed(4)}`
  }
  return usdFormatter.format(usd)
}

/** quota → 数值（用于图表 / 计算） */
export function quotaToUSD(quota: number) {
  return quota / QUOTA_PER_USD
}

export function formatUSD(usd: number) {
  if (usd !== 0 && Math.abs(usd) < 0.01) {
    return `$${usd.toFixed(4)}`
  }
  return usdFormatter.format(usd)
}

export function formatNumber(n: number) {
  return numberFormatter.format(n)
}

export function formatCompact(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

export function formatTokens(n: number) {
  return formatCompact(n)
}

export function formatPercent(n: number, digits = 1) {
  return `${n.toFixed(digits)}%`
}

const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

const fullDateFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/** UTC ISO8601 → 本地 "12-05 14:32" */
export function formatDateTime(iso: string) {
  return dateTimeFormatter.format(new Date(iso))
}

export function formatFullDateTime(iso: string) {
  return fullDateFormatter.format(new Date(iso))
}

export function formatTime(iso: string) {
  return timeFormatter.format(new Date(iso))
}

export function formatDate(iso: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso))
}

/** 相对时间："3 分钟前" */
export function formatRelative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.floor(diff / 60_000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hours = Math.floor(min / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} 天前`
  return formatDate(iso)
}