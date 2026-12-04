import { forwardRef } from 'react'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const Input = forwardRef<HTMLInputElement, ComponentProps<'input'>>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'h-9 w-full rounded-control border border-border bg-bg-input px-3 text-sm text-fg',
        'placeholder:text-fg-tertiary',
        'transition-[border-color,box-shadow] duration-150',
        'hover:border-border-strong',
        'focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/20',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'aria-invalid:border-danger/60 aria-invalid:ring-danger/15',
        className,
      )}
      {...props}
    />
  ),
)
Input.displayName = 'Input'

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  ComponentProps<'textarea'>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'min-h-24 w-full resize-y rounded-control border border-border bg-bg-input px-3 py-2 text-sm text-fg',
      'placeholder:text-fg-tertiary',
      'transition-[border-color,box-shadow] duration-150',
      'hover:border-border-strong',
      'focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/20',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  />
))
Textarea.displayName = 'Textarea'