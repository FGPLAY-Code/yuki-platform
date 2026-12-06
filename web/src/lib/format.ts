import i18n from '@/i18n'

/** quota 换算率来自后端 /api/settings/public 的 quotaPerUnit，启动时同步到这里。 */
export const DEFAULT_QUOTA_PER_UNIT = 500_000

let quotaPerUnit = DEFAULT_QUOTA_PER_UNIT

/** 设置当前换算率；非法值忽略，避免把全站金额算成 NaN。 */
export function setQuotaPerUnit(value: number) {
  if (Number.isFinite(value) && value > 0) {
    quotaPerUnit = value
  }
}

export function getQuotaPerUnit() {
  return quotaPerUnit
}

/** 当前语言（跟随 i18n），用于 Intl 的 locale。 */
function currentLocale() {
  return i18n.language || 'zh-CN'
}

const usdFormatters = new Map<string, Intl.NumberFormat>()

function usdFormatter() {
  const locale = currentLocale()
  let formatter = usdFormatters.get(locale)
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'USD',
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    usdFormatters.set(locale, formatter)
  }
  return formatter
}

const numberFormatters = new Map<string, Intl.NumberFormat>()

function numberFormatter() {
  const locale = currentLocale()
  let formatter = numberFormatters.get(locale)
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale)
    numberFormatters.set(locale, formatter)
  }
  return formatter
}

/** quota → "$12.45"（美元锚定；符号固定 $，数字格式跟随语言）。极小金额保留 4 位小数。 */
export function formatQuota(quota: number) {
  const usd = quota / quotaPerUnit
  if (usd === 0) return '$0.00'
  if (Math.abs(usd) < 0.01) {
    return `$${usd.toFixed(4)}`
  }
  return usdFormatter().format(usd)
}

/** quota → 数值（用于图表 / 计算） */
export function quotaToUSD(quota: number) {
  return quota / quotaPerUnit
}

export function formatUSD(usd: number) {
  if (usd !== 0 && Math.abs(usd) < 0.01) {
    return `$${usd.toFixed(4)}`
  }
  return usdFormatter().format(usd)
}

export function formatNumber(n: number) {
  return numberFormatter().format(n)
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

const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>()

function dateTimeFormatter() {
  const locale = currentLocale()
  let formatter = dateTimeFormatters.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    dateTimeFormatters.set(locale, formatter)
  }
  return formatter
}

const timeFormatters = new Map<string, Intl.DateTimeFormat>()

function timeFormatter() {
  const locale = currentLocale()
  let formatter = timeFormatters.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
    timeFormatters.set(locale, formatter)
  }
  return formatter
}

const fullDateFormatters = new Map<string, Intl.DateTimeFormat>()

function fullDateFormatter() {
  const locale = currentLocale()
  let formatter = fullDateFormatters.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    fullDateFormatters.set(locale, formatter)
  }
  return formatter
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>()

function dateFormatter() {
  const locale = currentLocale()
  let formatter = dateFormatters.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    dateFormatters.set(locale, formatter)
  }
  return formatter
}

/** UTC ISO8601 → 本地 "12-05 14:32" */
export function formatDateTime(iso: string) {
  return dateTimeFormatter().format(new Date(iso))
}

export function formatFullDateTime(iso: string) {
  return fullDateFormatter().format(new Date(iso))
}

export function formatTime(iso: string) {
  return timeFormatter().format(new Date(iso))
}

export function formatDate(iso: string) {
  return dateFormatter().format(new Date(iso))
}

/** 相对时间："3 分钟前" */
export function formatRelative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.floor(diff / 60_000)
  if (min < 1) return i18n.t('time.justNow')
  if (min < 60) return i18n.t('time.minutesAgo', { count: min })
  const hours = Math.floor(min / 60)
  if (hours < 24) return i18n.t('time.hoursAgo', { count: hours })
  const days = Math.floor(hours / 24)
  if (days < 30) return i18n.t('time.daysAgo', { count: days })
  return formatDate(iso)
}