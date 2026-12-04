import { QUOTA_PER_USD } from './format'
import type { Provider, ModelCategory } from '@/types/api'

export interface ModelMeta {
  displayName: string
  provider: Provider
  category: ModelCategory
  contextK: number
  description: string
}

const META: Record<string, Omit<ModelMeta, 'displayName'>> = {
  'gpt-4o': {
    provider: 'OpenAI',
    category: 'vision',
    contextK: 128,
    description: '旗舰多模态模型，均衡的推理与视觉能力。',
  },
  'gpt-4o-mini': {
    provider: 'OpenAI',
    category: 'chat',
    contextK: 128,
    description: '轻量高性价比，适合大批量文本任务。',
  },
  'o4-mini': {
    provider: 'OpenAI',
    category: 'chat',
    contextK: 200,
    description: '推理优化模型，链式思考与代码生成。',
  },
  'claude-sonnet-4': {
    provider: 'Anthropic',
    category: 'vision',
    contextK: 200,
    description: '长上下文写作与复杂代码重构的首选。',
  },
  'claude-opus-4': {
    provider: 'Anthropic',
    category: 'vision',
    contextK: 200,
    description: '最深度的推理能力，面向高难度任务。',
  },
  'gemini-2.5-pro': {
    provider: 'Google',
    category: 'vision',
    contextK: 1048,
    description: '百万级上下文，超长文档与视频理解。',
  },
  'gemini-2.5-flash': {
    provider: 'Google',
    category: 'chat',
    contextK: 1048,
    description: '极低延迟的多模态模型，流式对话友好。',
  },
  'deepseek-v3': {
    provider: 'DeepSeek',
    category: 'chat',
    contextK: 128,
    description: '中文与代码场景的高性价比开源模型。',
  },
  'text-embedding-3-large': {
    provider: 'OpenAI',
    category: 'embedding',
    contextK: 8,
    description: '3072 维向量，检索与聚类场景。',
  },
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
}

export function modelMeta(id: string): ModelMeta {
  const meta = META[id]
  return {
    displayName: DISPLAY_NAMES[id] ?? id,
    provider: meta?.provider ?? 'OpenAI',
    category: meta?.category ?? 'chat',
    contextK: meta?.contextK ?? 128,
    description: meta?.description ?? 'OpenAI 兼容模型，按上游官方定价计费。',
  }
}

/** quota → 展示用 USD；仅用于图表等需要美元数值的场景。 */
export function quotaToUSDValue(quota: number) {
  return quota / QUOTA_PER_USD
}