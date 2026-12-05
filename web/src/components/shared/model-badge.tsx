import { StatusDot } from './status-dot'
import { cn } from '@/lib/utils'

const providerTone: Record<string, string> = {
  OpenAI: 'bg-primary/70',
  Anthropic: 'bg-accent/70',
  Google: 'bg-success/70',
  DeepSeek: 'bg-warning/70',
  Alibaba: 'bg-info/70',
}

export function ModelBadge({
  name,
  provider,
  className,
}: {
  name: string
  provider?: string
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] items-center gap-1.5 rounded-tag border border-white/[0.06] bg-white/[0.04] px-1.5 font-mono text-[11.5px] text-fg-secondary',
        className,
      )}
    >
      {provider && (
        <StatusDot
          tone="neutral"
          className={cn('size-1', providerTone[provider] ?? 'bg-fg-tertiary')}
        />
      )}
      {name}
    </span>
  )
}