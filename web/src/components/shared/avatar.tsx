import { cn } from '@/lib/utils'

const palettes = [
  'from-[#4a4162] to-[#2f2a3d] text-[#E4DCF7]',
  'from-[#3c4a5e] to-[#28303c] text-[#D6E6F7]',
  'from-[#5a4150] to-[#382a33] text-[#F7DCE4]',
  'from-[#3f5348] to-[#29352f] text-[#D8F0E2]',
  'from-[#554b35] to-[#363024] text-[#F2E6C9]',
]

export function Avatar({
  name,
  size = 'md',
  className,
}: {
  name: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
}) {
  const initial = name.slice(0, 1).toUpperCase()
  const hash = Array.from(name).reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
  const palette = palettes[hash % palettes.length]

  return (
    <span
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-full bg-gradient-to-br font-medium',
        palette,
        size === 'sm' && 'size-7 text-[11px]',
        size === 'md' && 'size-8 text-[13px]',
        size === 'lg' && 'size-12 text-[17px]',
        className,
      )}
      aria-hidden="true"
    >
      {initial}
    </span>
  )
}