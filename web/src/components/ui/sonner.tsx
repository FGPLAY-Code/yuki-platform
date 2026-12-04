import type { CSSProperties } from 'react'
import { Toaster as SonnerToaster } from 'sonner'

export function Toaster() {
  return (
    <SonnerToaster
      theme="dark"
      position="bottom-right"
      closeButton
      gap={10}
      style={
        {
          '--normal-bg': 'var(--color-bg-elevated)',
          '--normal-text': 'var(--color-fg)',
          '--normal-border': 'var(--color-border)',
          '--success-bg': 'var(--color-bg-elevated)',
          '--success-text': 'var(--color-fg)',
          '--success-border': 'var(--color-success)',
          '--error-bg': 'var(--color-bg-elevated)',
          '--error-text': 'var(--color-fg)',
          '--error-border': 'var(--color-danger)',
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            '!rounded-card !border !border-border !bg-bg-elevated !text-fg !shadow-flyout !text-[13px]',
          description: '!text-fg-secondary',
          actionButton: '!bg-primary !text-primary-fg !rounded-[4px]',
          cancelButton: '!bg-white/5 !text-fg-secondary !rounded-[4px]',
        },
      }}
    />
  )
}