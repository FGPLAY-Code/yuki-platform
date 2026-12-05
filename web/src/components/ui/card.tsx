import * as React from 'react'
import { cn, trackReveal } from '@/lib/utils'

export function Card({
  className,
  onPointerMove,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn('surface-card rounded-card reveal', className)}
      onPointerMove={(event) => {
        trackReveal(event)
        onPointerMove?.(event)
      }}
      {...props}
    />
  )
}

export function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn('flex items-start justify-between gap-4 px-5 pt-5', className)}
      {...props}
    />
  )
}

export function CardTitle({ className, ...props }: React.ComponentProps<'h3'>) {
  return (
    <h3
      className={cn('text-[15px] font-semibold leading-6 text-fg', className)}
      {...props}
    />
  )
}

export function CardDescription({
  className,
  ...props
}: React.ComponentProps<'p'>) {
  return (
    <p
      className={cn('mt-0.5 text-[12.5px] text-fg-secondary', className)}
      {...props}
    />
  )
}

export function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('p-5', className)} {...props} />
}

export function CardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn('flex items-center gap-2 border-t border-border/70 px-5 py-3', className)}
      {...props}
    />
  )
}