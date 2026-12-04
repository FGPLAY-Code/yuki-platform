import { cva, type VariantProps } from 'class-variance-authority'
import * as React from 'react'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-tag border font-medium leading-none',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-white/[0.06] text-fg-secondary',
        primary: 'border-primary/20 bg-primary-subtle text-primary',
        accent: 'border-accent/25 bg-accent-subtle text-accent',
        success: 'border-success/20 bg-success-subtle text-success',
        warning: 'border-warning/20 bg-warning-subtle text-warning',
        danger: 'border-danger/20 bg-danger-subtle text-danger',
        info: 'border-info/20 bg-info-subtle text-info',
        outline: 'border-border bg-transparent text-fg-secondary',
      },
      size: {
        sm: 'h-5 px-1.5 text-[11px]',
        md: 'h-[22px] px-2 text-[11.5px]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'md',
    },
  },
)

export function Badge({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return (
    <span className={cn(badgeVariants({ variant, size }), className)} {...props} />
  )
}