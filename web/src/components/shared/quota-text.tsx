import { cn } from '@/lib/utils'
import { formatQuota } from '@/lib/format'

export function QuotaText({
  quota,
  className,
  accent = false,
  prefix,
}: {
  quota: number
  className?: string
  accent?: boolean
  prefix?: string
}) {
  return (
    <span
      className={cn(
        'font-mono tabular',
        accent && 'text-accent',
        className,
      )}
    >
      {prefix}
      {formatQuota(quota)}
    </span>
  )
}