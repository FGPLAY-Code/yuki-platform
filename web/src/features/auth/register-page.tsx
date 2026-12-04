import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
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

const registerSchema = z
  .object({
    username: z
      .string()
      .min(2, '用户名至少 2 个字符')
      .max(64, '用户名最多 64 个字符')
      .regex(/^[\p{L}\p{N}_-]+$/u, '仅支持字母、数字、下划线、短横线或中文'),
    email: z.email('请输入有效的邮箱地址'),
    password: z.string().min(8, '密码至少 8 位'),
    confirm: z.string(),
  })
  .refine((values) => values.password === values.confirm, {
    path: ['confirm'],
    message: '两次输入的密码不一致',
  })

type RegisterValues = z.infer<typeof registerSchema>

export function RegisterPage() {
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  const registerUser = useAuthStore((s) => s.register)
  const navigate = useNavigate()
  const [showPassword, setShowPassword] = useState(false)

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
      toast.success('账号已创建', {
        description: `欢迎加入，${created.username}。已到账 ${formatQuota(created.quota)} 体验额度。`,
      })
      navigate('/dashboard', { replace: true })
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  return (
    <AuthLayout
      headline="从第一行请求，"
      highlight="开始你的构建。"
      description="创建账号即可获得体验额度。所有密钥、用量与账单集中在一个控制台，随时导出、随时撤销。"
    >
      <div className="mb-7">
        <h2 className="text-[24px] font-semibold tracking-[-0.01em] text-fg">
          创建账号
        </h2>
        <p className="mt-1.5 text-[13px] text-fg-secondary">
          几分钟内接入全部主流模型。
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="username">用户名</Label>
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
          <Label htmlFor="register-email">邮箱</Label>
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
            <Label htmlFor="register-password">密码</Label>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-tertiary" />
              <Input
                id="register-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="≥ 8 位"
                className="pl-9 pr-8"
                aria-invalid={!!errors.password}
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-[4px] p-1 text-fg-tertiary hover:text-fg-secondary"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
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
            <Label htmlFor="register-confirm">确认密码</Label>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-tertiary" />
              <Input
                id="register-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="再次输入"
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
          {isSubmitting ? '创建中…' : '创建账号'}
          {!isSubmitting && <ArrowRight className="size-4" />}
        </Button>
      </form>

      <div className="mt-5 text-center text-[12.5px] text-fg-tertiary">
        已有账号？{' '}
        <Link
          to="/login"
          className="font-medium text-primary underline-offset-2 hover:underline"
        >
          直接登录
        </Link>
      </div>

      <div className="mt-8 rounded-card border border-border/70 bg-white/[0.02] px-3.5 py-2.5 text-center text-[11px] leading-relaxed text-fg-tertiary">
        注册即赠送体验额度，金额由站点设置中的「注册赠送额度」控制
      </div>
    </AuthLayout>
  )
}