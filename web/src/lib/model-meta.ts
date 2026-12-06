import i18n from '@/i18n'
import { quotaToUSD } from './format'
import type { Provider, ModelCategory } from '@/types/api'

export interface ModelMeta {
  displayName: string
  provider: Provider
  category: ModelCategory
  contextK: number
  description: string
}

interface ModelStaticMeta {
  provider: Provider
  category: ModelCategory
  contextK: number
}

const META: Record<string, ModelStaticMeta> = {
  'gpt-4o': {
    provider: 'OpenAI',
    category: 'vision',
    contextK: 128,
  },
  'gpt-4o-mini': {
    provider: 'OpenAI',
    category: 'chat',
    contextK: 128,
  },
  'o4-mini': {
    provider: 'OpenAI',
    category: 'chat',
    contextK: 200,
  },
  'claude-sonnet-4': {
    provider: 'Anthropic',
    category: 'vision',
    contextK: 200,
  },
  'claude-opus-4': {
    provider: 'Anthropic',
    category: 'vision',
    contextK: 200,
  },
  'gemini-2.5-pro': {
    provider: 'Google',
    category: 'vision',
    contextK: 1048,
  },
  'gemini-2.5-flash': {
    provider: 'Google',
    category: 'chat',
    contextK: 1048,
  },
  'deepseek-v3': {
    provider: 'DeepSeek',
    category: 'chat',
    contextK: 128,
  },
  'text-embedding-3-large': {
    provider: 'OpenAI',
    category: 'embedding',
    contextK: 8,
  },
  'Qwen3.8 27B Cloud': {
    provider: 'Alibaba',
    category: 'vision',
    contextK: 128,
  },
  'Qwen3.8 27B US': {
    provider: 'Alibaba',
    category: 'vision',
    contextK: 256,
  },
  'Qwen3.8 27B': { provider: 'Alibaba', category: 'chat', contextK: 0 },
  'openai/gpt-oss-20b': {
    provider: 'OpenAI',
    category: 'chat',
    contextK: 128,
  },
  'openai/gpt-oss-120b': {
    provider: 'OpenAI',
    category: 'chat',
    contextK: 128,
  },
  'DeepSeek-V4.1-Flash': { provider: 'DeepSeek', category: 'chat', contextK: 0 },
  'glm-5.3': { provider: 'Zhipu', category: 'chat', contextK: 0 },
  'glm-5.3-flash': { provider: 'Zhipu', category: 'chat', contextK: 0 },
  'kimi-k3': { provider: 'Moonshot', category: 'chat', contextK: 0 },
  'kimi-k3.1-pro': { provider: 'Moonshot', category: 'chat', contextK: 0 },
  'MiniMax-M3.1-Flash': { provider: 'MiniMax', category: 'chat', contextK: 0 },
  'Qwen3-Embedding-8B': { provider: 'Alibaba', category: 'embedding', contextK: 0 },
  'Qwen3.6-35B-A3B': { provider: 'Alibaba', category: 'chat', contextK: 0 },
  'Qwen3.8-27B': { provider: 'Alibaba', category: 'chat', contextK: 0 },
  'Qwen3.8-Flash-Next': { provider: 'Alibaba', category: 'chat', contextK: 0 },
  'sensenova-6.8-flash': { provider: 'SenseNova', category: 'chat', contextK: 0 },
  'sensenova-6.8-flash-lite': { provider: 'SenseNova', category: 'chat', contextK: 0 },
  'spark-x2.5': { provider: 'iFlytek', category: 'chat', contextK: 0 },
  'step-5': { provider: 'StepFun', category: 'chat', contextK: 0 },
  'step-5-preview': { provider: 'StepFun', category: 'chat', contextK: 0 },
}

const DESCRIPTION_KEYS: Record<string, string> = {
  'Qwen3.8 27B Cloud': 'models.descriptions.qwenCloud',
  'Qwen3.8 27B US': 'models.descriptions.qwenUS',
  'Qwen3.8 27B': 'models.descriptions.qwenHCN',
  'openai/gpt-oss-20b': 'models.descriptions.oss20b',
  'openai/gpt-oss-120b': 'models.descriptions.oss120b',
}

const DISPLAY_NAMES: Record<string, string> = {
  'gpt-4o': 'GPT-4o',
  'gpt-4o-mini': 'GPT-4o mini',
  'o4-mini': 'o4-mini',
  'claude-sonnet-4': 'Claude Sonnet 4',
  'claude-opus-4': 'Claude Opus 4',
  'gemini-2.5-pro': 'Gemini 2.5 Pro',
  'gemini-2.5-flash': 'Gemini 2.5 Flash',
  'deepseek-v3': 'DeepSeek V3',
  'text-embedding-3-large': 'Embedding 3 Large',
  'qwen/qwen3.8-27b': 'Qwen3.8 27B',
  'openai/gpt-oss-20b': 'GPT-OSS 20B',
  'openai/gpt-oss-120b': 'GPT-OSS 120B',
}

// 上游原始 ID 可能带厂商前缀（qwen/...、openai/...）或大小写不同，
// 先按原样匹配，再退化到去前缀/忽略大小写，避免显示错误厂商。
function resolveMetaKey(id: string): string {
  if (META[id]) return id
  const tail = id.includes('/') ? id.slice(id.lastIndexOf('/') + 1) : id
  if (META[tail]) return tail
  const lower = tail.toLowerCase()
  return Object.keys(META).find((key) => key.toLowerCase() === lower) ?? id
}

export function modelMeta(id: string): ModelMeta {
  const key = resolveMetaKey(id)
  const meta = META[key]
  const descriptionKey =
    DESCRIPTION_KEYS[id] ?? DESCRIPTION_KEYS[key] ?? `models.descriptions.${key}`
  return {
    displayName: DISPLAY_NAMES[id] ?? DISPLAY_NAMES[key] ?? id,
    provider: meta?.provider ?? 'OpenAI',
    category: meta?.category ?? 'chat',
    contextK: meta?.contextK ?? 128,
    description: i18n.t(descriptionKey, {
      defaultValue: i18n.t('models.descriptions.default'),
    }),
  }
}

/** 对外只标注模型开发商，不暴露实际供给渠道（中转/云厂商）。 */
export function providerLabel(provider: Provider): string {
  return i18n.t(`models.providers.${provider}`, { defaultValue: provider })
}

/** quota → 展示用 USD；仅用于图表等需要美元数值的场景。 */
export function quotaToUSDValue(quota: number) {
  return quotaToUSD(quota)
}