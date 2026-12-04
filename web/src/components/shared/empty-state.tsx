import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon
  title: string
  description?: string
  action?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center px-6 py-14 text-center',
        className,
      )}
    >
      <div className="grid size-11 place-items-center rounded-card border border-white/[0.06] bg-white/[0.03] text-fg-tertiary">
        <Icon className="size-5" />
      </div>
      <div className="mt-4 text-[14px] font-medium text-fg">{title}</div>
      {description && (
        <p className="mt-1 max-w-sm text-[12.5px] text-fg-secondary">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}