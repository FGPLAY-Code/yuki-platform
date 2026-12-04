import { palette } from '@/lib/palette'
import { cn } from '@/lib/utils'

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn('size-7 shrink-0', className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="yuki-mark-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.primaryBright} />
          <stop offset="55%" stopColor={palette.primary} />
          <stop offset="100%" stopColor={palette.info} />
        </linearGradient>
      </defs>
      <path
        d="M16 3.8 28.2 16 16 28.2 3.8 16Z"
        fill="rgba(185,167,230,0.08)"
        stroke="url(#yuki-mark-g)"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M16 10.4 21.6 16 16 21.6 10.4 16Z"
        fill="url(#yuki-mark-g)"
        opacity="0.28"
      />
      <circle cx="16" cy="16" r="2.6" fill="url(#yuki-mark-g)" />
    </svg>
  )
}

export function Logo({
  collapsed = false,
  className,
}: {
  collapsed?: boolean
  className?: string
}) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <LogoMark />
      {!collapsed && (
        <div className="flex items-baseline gap-1.5 leading-none">
          <span className="text-[15px] font-semibold tracking-[-0.01em] text-fg">
            Yuki
          </span>
          <span className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-fg-tertiary">
            Platform
          </span>
        </div>
      )}
    </div>
  )
}