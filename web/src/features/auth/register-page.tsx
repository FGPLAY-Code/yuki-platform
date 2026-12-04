import { useMemo, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowRight, Eye, EyeOff, Lock, Mail, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { useAuthStore } from '@/stores/auth'
import { errorMessage } from '@/lib/api-client'
import { formatQuota } from '@/lib/format'
import { AuthLayout } from './auth-layout'
import { AuthLoading } from '@/components/shared/auth-loading'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type RegisterValues = {
  username: string
  email: string
  password: string
  confirm: string
}

export function RegisterPage() {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  const registerUser = useAuthStore((s) => s.register)
  const navigate = useNavigate()
  const [showPassword, setShowPassword] = useState(false)

  const registerSchema = useMemo(
    () =>
      z
        .object({
          username: z
            .string()
            .min(2, t('auth.usernameMin', { count: 2 }))
            .max(64, t('auth.usernameMax', { count: 64 }))
            .regex(/^[\p{L}\p{N}_-]+$/u, t('auth.usernamePattern')),
          email: z.email(t('auth.emailInvalid')),
          password: z.string().min(8, t('auth.passwordMin', { count: 8 })),
          confirm: z.string(),
        })
        .refine((values) => values.password === values.confirm, {
          path: ['confirm'],
          message: t('auth.passwordMismatch'),
        }),
    [t, i18n.language],
  )

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { username: '', email: '', password: '', confirm: '' },
  })

  if (status === 'loading') return <AuthLoading />
  if (status === 'authenticated' && user) {
    return <Navigate to="/dashboard" replace />
  }

  async function onSubmit(values: RegisterValues) {
    try {
      const created = await registerUser({
        username: values.username,
        email: values.email,
        password: values.password,
      })
      toast.success(t('auth.registerToastTitle'), {
        description: t('auth.registerToastDescription', {
          name: created.username,
          quota: formatQuota(created.quota),
        }),
      })
      navigate('/dashboard', { replace: true })
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  return (
    <AuthLayout
      headline={t('auth.heroRegisterHeadline')}
      highlight={t('auth.heroRegisterHighlight')}
      description={t('auth.heroRegisterDescription')}
    >
      <div className="mb-7">
        <h2 className="text-[24px] font-semibold tracking-[-0.01em] text-fg">
          {t('auth.registerTitle')}
        </h2>
        <p className="mt-1.5 text-[13px] text-fg-secondary">
          {t('auth.registerSubtitle')}
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="username">{t('auth.username')}</Label>
          <div className="relative mt-1.5">
            <UserRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-tertiary" />
            <Input
              id="username"
              autoComplete="username"
              placeholder="yuki"
              className="pl-9"
              aria-invalid={!!errors.username}
              {...register('username')}
            />
          </div>
          {errors.username && (
            <p className="mt-1.5 text-[11.5px] text-danger">
              {errors.username.message}
            </p>
          )}
        </div>

        <div>
          <Label htmlFor="register-email">{t('auth.email')}</Label>
          <div className="relative mt-1.5">
            <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-tertiary" />
            <Input
              id="register-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              className="pl-9"
              aria-invalid={!!errors.email}
              {...register('email')}
            />
          </div>
          {errors.email && (
            <p className="mt-1.5 text-[11.5px] text-danger">
              {errors.email.message}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="register-password">{t('auth.password')}</Label>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-tertiary" />
              <Input
                id="register-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder={t('auth.passwordMinPlaceholder')}
                className="pl-9 pr-8"
                aria-invalid={!!errors.password}
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-[4px] p-1 text-fg-tertiary hover:text-fg-secondary"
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
              <p className="mt-1.5 text-[11px] text-danger">
                {errors.password.message}
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="register-confirm">{t('auth.confirmPassword')}</Label>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-tertiary" />
              <Input
                id="register-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder={t('auth.confirmPlaceholder')}
                className="pl-9"
                aria-invalid={!!errors.confirm}
                {...register('confirm')}
              />
            </div>
            {errors.confirm && (
              <p className="mt-1.5 text-[11px] text-danger">
                {errors.confirm.message}
              </p>
            )}
          </div>
        </div>

        <Button
          type="submit"
          size="lg"
          variant="primary"
          className="mt-1 w-full"
          disabled={isSubmitting}
        >
          {isSubmitting ? t('auth.creating') : t('auth.registerTitle')}
          {!isSubmitting && <ArrowRight className="size-4" />}
        </Button>
      </form>

      <div className="mt-5 text-center text-[12.5px] text-fg-tertiary">
        {t('auth.hasAccount')}{' '}
        <Link
          to="/login"
          className="font-medium text-primary underline-offset-2 hover:underline"
        >
          {t('auth.loginNow')}
        </Link>
      </div>

      <div className="mt-8 rounded-card border border-border/70 bg-white/[0.02] px-3.5 py-2.5 text-center text-[11px] leading-relaxed text-fg-tertiary">
        {t('auth.registerHint')}
      </div>
    </AuthLayout>
  )
}