import * as SwitchPrimitive from '@radix-ui/react-switch'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Switch({
  className,
  ...props
}: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        'peer inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-border-strong bg-bg-input p-[2px]',
        'transition-colors duration-150 hover:border-fg-tertiary',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 focus-visible:ring-offset-bg-base',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'data-[state=checked]:border-primary data-[state=checked]:bg-primary',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          'pointer-events-none block size-3.5 rounded-full bg-fg-secondary shadow-[0_1px_2px_rgba(0,0,0,0.4)]',
          'transition-[transform,background-color,width] duration-150',
          'data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-primary-fg',
        )}
      />
    </SwitchPrimitive.Root>
  )
}