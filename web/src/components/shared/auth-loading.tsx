import { useTranslation } from 'react-i18next'
import { Logo } from './logo'

export function AuthLoading() {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5">
      <Logo />
      <div className="flex items-center gap-2 text-[12px] text-fg-tertiary">
        <span className="size-1.5 animate-pulse rounded-full bg-primary" />
        {t('loading.restoringSession')}
      </div>
    </div>
  )
}