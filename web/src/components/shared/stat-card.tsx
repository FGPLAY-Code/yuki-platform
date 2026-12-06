import { ArrowDownRight, ArrowUpRight, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'

function Sparkline({ points, className }: { points: number[]; className?: string }) {
  const w = 96
  const h = 28
  // 空数组或单点会让坐标变成 NaN，这里直接不画线（新用户常见）。
  if (points.length < 2) {
    return (
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className={cn('h-7 w-24 overflow-visible', className)}
        fill="none"
        aria-hidden="true"
      >
        <line
          x1="0"
          y1={h - 3}
          x2={w}
          y2={h - 3}
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.35"
        />
      </svg>
    )
  }
  const max = Math.max(...points)
  const min = Math.min(...points)
  const range = max - min || 1
  const d = points
    .map((p, i) => {
      const x = (i / (points.length - 1)) * w
      const y = h - 3 - ((p - min) / range) * (h - 6)
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className={cn('h-7 w-24 overflow-visible', className)}
      fill="none"
      aria-hidden="true"
    >
      <path
        d={d}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={w}
        cy={h - 3 - ((points[points.length - 1] - min) / range) * (h - 6)}
        r="2"
        fill="currentColor"
      />
    </svg>
  )
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  trend,
  spark,
  accent = false,
  footer,
  className,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  icon?: LucideIcon
  trend?: { value: string; positive?: boolean; label?: string }
  spark?: number[]
  accent?: boolean
  footer?: ReactNode
  className?: string
}) {
  return (
    <Card className={cn('relative overflow-hidden p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <span className="text-[12.5px] font-medium text-fg-secondary">{label}</span>
        {Icon && (
          <span className="grid size-7 place-items-center rounded-[6px] border border-white/[0.05] bg-white/[0.03] text-fg-tertiary">
            <Icon className="size-3.5" />
          </span>
        )}
      </div>
      <div className="mt-2.5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div
            className={cn(
              'font-mono text-[28px] leading-none tracking-[-0.02em] tabular',
              accent ? 'text-accent' : 'text-fg',
            )}
          >
            {value}
          </div>
          {hint && (
            <div className="mt-2 text-[12px] text-fg-tertiary">{hint}</div>
          )}
        </div>
        {spark && (
          <span className="mb-1 text-primary/70">
            <Sparkline points={spark} />
          </span>
        )}
      </div>
      {trend && (
        <div className="mt-3 flex items-center gap-1.5 text-[11.5px]">
          <span
            className={cn(
              'inline-flex h-5 items-center gap-0.5 rounded-tag px-1.5 font-medium',
              trend.positive === false
                ? 'bg-danger-subtle text-danger'
                : 'bg-success-subtle text-success',
            )}
          >
            {trend.positive === false ? (
              <ArrowDownRight className="size-3" />
            ) : (
              <ArrowUpRight className="size-3" />
            )}
            {trend.value}
          </span>
          {trend.label && <span className="text-fg-tertiary">{trend.label}</span>}
        </div>
      )}
      {footer}
    </Card>
  )
}