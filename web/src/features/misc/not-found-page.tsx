import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { Logo } from '@/components/shared/logo'
import { Button } from '@/components/ui/button'

export function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6">
      <Logo />
      <div className="mt-10 font-mono text-[64px] leading-none tracking-[-0.04em] text-fg">
        404
      </div>
      <p className="mt-3 text-[13px] text-fg-secondary">
        {t('notFound.message')}
      </p>
      <Button asChild variant="secondary" className="mt-6">
        <Link to="/dashboard">
          <ArrowLeft />
          {t('notFound.back')}
        </Link>
      </Button>
    </div>
  )
}