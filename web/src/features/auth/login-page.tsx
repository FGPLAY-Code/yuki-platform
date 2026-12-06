import { useMemo, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowRight, Eye, EyeOff, Lock, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { useAuthStore } from '@/stores/auth'
import { errorMessage } from '@/lib/api-client'
import { AuthLayout } from './auth-layout'
import { AuthLoading } from '@/components/shared/auth-loading'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type LoginValues = {
  account: string
  password: string
}

export function LoginPage() {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  const login = useAuthStore((s) => s.login)
  const navigate = useNavigate()
  const location = useLocation()
  // 未登录被拦截时 RequireAuth 会把原路径放进 state.from，登录后回到那里。
  const from =
    typeof location.state === 'object' && location.state &&
    'from' in location.state &&
    typeof (location.state as { from?: unknown }).from === 'string'
      ? (location.state as { from: string }).from
      : '/dashboard'
  const [showPassword, setShowPassword] = useState(false)

  const loginSchema = useMemo(
    () =>
      z.object({
        account: z.string().min(1, t('auth.accountRequired')),
        password: z.string().min(1, t('auth.passwordRequired')),
      }),
    [t, i18n.language],
  )

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { account: '', password: '' },
  })

  if (status === 'loading') return <AuthLoading />
  if (status === 'authenticated' && user) {
    return <Navigate to={from} replace />
  }

  async function onSubmit(values: LoginValues) {
    try {
      const loggedIn = await login(values.account, values.password)
      toast.success(t('auth.welcomeToast', { name: loggedIn.username }), {
        description:
          loggedIn.role === 'admin'
            ? t('auth.welcomeToastAdmin')
            : t('auth.welcomeToastUser'),
      })
      navigate(from, { replace: true })
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  return (
    <AuthLayout
      headline={t('auth.heroLoginHeadline')}
      highlight={t('auth.heroLoginHighlight')}
      description={t('auth.heroLoginDescription')}
    >
      <div className="mb-7">
        <h2 className="text-[24px] font-semibold tracking-[-0.01em] text-fg">
          {t('auth.welcomeBack')}
        </h2>
        <p className="mt-1.5 text-[13px] text-fg-secondary">
          {t('auth.loginSubtitle')}
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="account">{t('auth.accountOrEmail')}</Label>
          <div className="relative mt-1.5">
            <UserRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-tertiary" />
            <Input
              id="account"
              autoComplete="username"
              placeholder={t('auth.accountPlaceholder')}
              className="pl-9"
              aria-invalid={!!errors.account}
              {...register('account')}
            />
          </div>
          {errors.account && (
            <p className="mt-1.5 text-[11.5px] text-danger">
              {errors.account.message}
            </p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between">
            <Label htmlFor="password">{t('auth.password')}</Label>
            <button
              type="button"
              onClick={() => toast(t('auth.forgotPasswordToast'))}
              className="text-[11.5px] text-fg-tertiary transition-colors hover:text-fg-secondary"
            >
              {t('auth.forgotPassword')}
            </button>
          </div>
          <div className="relative mt-1.5">
            <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-tertiary" />
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="••••••••"
              className="px-9"
              aria-invalid={!!errors.password}
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-[4px] p-1 text-fg-tertiary transition-colors hover:text-fg-secondary"
              aria-label={
                showPassword ? t('auth.hidePassword') : t('auth.showPassword')
              }
            >
              {showPassword ? (
                <EyeOff className="size-3.5" />
              ) : (
                <Eye className="size-3.5" />
              )}
            </button>
          </div>
          {errors.password && (
            <p className="mt-1.5 text-[11.5px] text-danger">
              {errors.password.message}
            </p>
          )}
        </div>

        <Button
          type="submit"
          size="lg"
          variant="primary"
          className="mt-1 w-full"
          disabled={isSubmitting}
        >
          {isSubmitting ? t('auth.signingIn') : t('auth.login')}
          {!isSubmitting && <ArrowRight className="size-4" />}
        </Button>
      </form>

      <div className="mt-5 text-center text-[12.5px] text-fg-tertiary">
        {t('auth.noAccount')}{' '}
        <Link
          to="/register"
          className="font-medium text-primary underline-offset-2 hover:underline"
        >
          {t('auth.registerTitle')}
        </Link>
      </div>

      <div className="mt-8 rounded-card border border-border/70 bg-white/[0.02] px-3.5 py-2.5 text-center text-[11px] leading-relaxed text-fg-tertiary">
        {t('auth.adminHintPrefix')} <span className="font-mono">INIT_ROOT_*</span>{' '}
        {t('auth.adminHintSuffix')}
      </div>
    </AuthLayout>
  )
}