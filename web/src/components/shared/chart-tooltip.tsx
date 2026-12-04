import { palette } from '@/lib/palette'
import { cn } from '@/lib/utils'

interface TooltipItem {
  name?: string | number
  value?: number | string
  color?: string
  dataKey?: string | number
}

export function ChartTooltip({
  active,
  payload,
  label,
  format,
  labelFormatter,
  className,
}: {
  active?: boolean
  payload?: TooltipItem[]
  label?: string | number
  format?: (value: number) => string
  labelFormatter?: (label: string | number | undefined) => string
  className?: string
}) {
  if (!active || !payload?.length) return null

  return (
    <div
      className={cn(
        'min-w-[132px] rounded-card border border-border bg-bg-elevated/95 px-3 py-2 shadow-flyout backdrop-blur-md',
        className,
      )}
    >
      <div className="mb-1.5 text-[11px] text-fg-tertiary">
        {labelFormatter ? labelFormatter(label) : label}
      </div>
      <div className="space-y-1">
        {payload.map((item, i) => (
          <div
            key={i}
            className="flex items-center justify-between gap-4 text-[12px]"
          >
            <span className="flex items-center gap-1.5 text-fg-secondary">
              <span
                className="size-1.5 rounded-full"
                style={{ background: item.color ?? palette.primary }}
              />
              {item.name}
            </span>
            <span className="font-mono tabular text-fg">
              {typeof item.value === 'number' && format
                ? format(item.value)
                : item.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}