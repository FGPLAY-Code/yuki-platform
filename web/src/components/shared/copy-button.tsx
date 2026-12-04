import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn, copyText } from '@/lib/utils'

export function CopyButton({
  value,
  label = '复制',
  className,
  size = 'icon-sm',
}: {
  value: string
  label?: string
  className?: string
  size?: 'icon-sm' | 'sm'
}) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    const ok = await copyText(value)
    if (!ok) {
      toast.error('复制失败，请手动选择文本')
      return
    }
    setCopied(true)
    toast.success('已复制到剪贴板')
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size={size}
      onClick={handleCopy}
      className={cn('shrink-0 text-fg-tertiary hover:text-fg', className)}
      title={label}
      aria-label={label}
    >
      {copied ? (
        <Check className="size-3.5 text-success" />
      ) : (
        <Copy className="size-3.5" />
      )}
    </Button>
  )
}