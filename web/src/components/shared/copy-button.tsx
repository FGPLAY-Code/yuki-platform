import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn, copyText } from '@/lib/utils'

export function CopyButton({
  value,
  label,
  className,
  size = 'icon-sm',
}: {
  value: string
  label?: string
  className?: string
  size?: 'icon-sm' | 'sm'
}) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const labelText = label ?? t('copy.label')

  async function handleCopy() {
    const ok = await copyText(value)
    if (!ok) {
      toast.error(t('copy.failed'))
      return
    }
    setCopied(true)
    toast.success(t('copy.copied'))
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size={size}
      onClick={handleCopy}
      className={cn('shrink-0 text-fg-tertiary hover:text-fg', className)}
      title={labelText}
      aria-label={labelText}
    >
      {copied ? (
        <Check className="size-3.5 text-success" />
      ) : (
        <Copy className="size-3.5" />
      )}
    </Button>
  )
}