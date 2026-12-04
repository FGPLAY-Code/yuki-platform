import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from '@radix-ui/react-slot'
import * as React from 'react'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'focus-ring inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-control font-medium transition-[background-color,color,border-color,box-shadow,transform,opacity] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary:
          'bg-primary text-primary-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_2px_10px_-2px_rgba(185,167,230,0.4)] hover:bg-primary-hover active:bg-primary-active',
        secondary:
          'border border-border bg-bg-card text-fg hover:border-border-strong hover:bg-bg-elevated',
        outline:
          'border border-border bg-transparent text-fg-secondary hover:bg-white/[0.04] hover:text-fg',
        ghost:
          'text-fg-secondary hover:bg-white/[0.05] hover:text-fg',
        subtle:
          'bg-primary-subtle text-primary hover:bg-primary/[0.18]',
        danger:
          'border border-danger/25 bg-danger-subtle text-danger hover:bg-danger/[0.18]',
        'danger-solid':
          'bg-danger text-danger-fg hover:bg-danger-hover active:bg-danger-active',
      },
      size: {
        sm: 'h-8 rounded-[5px] px-3 text-[13px]',
        md: 'h-9 px-4 text-sm',
        lg: 'h-10 px-5 text-sm',
        icon: 'size-9',
        'icon-sm': 'size-8 rounded-[5px]',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
)

export interface ButtonProps
  extends React.ComponentProps<'button'>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : 'button'
  return (
    <Comp
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export { buttonVariants }