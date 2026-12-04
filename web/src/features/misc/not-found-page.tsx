import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { Logo } from '@/components/shared/logo'
import { Button } from '@/components/ui/button'

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6">
      <Logo />
      <div className="mt-10 font-mono text-[64px] leading-none tracking-[-0.04em] text-fg">
        404
      </div>
      <p className="mt-3 text-[13px] text-fg-secondary">
        这个页面不存在，或已被移动到其他位置。
      </p>
      <Button asChild variant="secondary" className="mt-6">
        <Link to="/dashboard">
          <ArrowLeft />
          返回仪表盘
        </Link>
      </Button>
    </div>
  )
}