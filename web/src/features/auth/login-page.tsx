import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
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

const loginSchema = z.object({
  account: z.string().min(1, '请输入账号或邮箱'),
  password: z.string().min(1, '请输入密码'),
})

type LoginValues = z.infer<typeof loginSchema>

export function LoginPage() {
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  const login = useAuthStore((s) => s.login)
  const navigate = useNavigate()
  const [showPassword, setShowPassword] = useState(false)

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
    return <Navigate to="/dashboard" replace />
  }

  async function onSubmit(values: LoginValues) {
    try {
      const loggedIn = await login(values.account, values.password)
      toast.success(`欢迎回来，${loggedIn.username}`, {
        description:
          loggedIn.role === 'admin' ? '已进入管理员视图' : '已进入用户控制台',
      })
      navigate('/dashboard', { replace: true })
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  return (
    <AuthLayout
      headline="一个平台，"
      highlight="接入所有模型。"
      description="统一密钥、统一额度、统一日志。把 OpenAI、Claude、Gemini 的接入成本压缩成一行 base URL。"
    >
      <div className="mb-7">
        <h2 className="text-[24px] font-semibold tracking-[-0.01em] text-fg">
          欢迎回来
        </h2>
        <p className="mt-1.5 text-[13px] text-fg-secondary">
          登录后继续管理你的密钥与额度。
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="account">账号或邮箱</Label>
          <div className="relative mt-1.5">
            <UserRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-tertiary" />
            <Input
              id="account"
              autoComplete="username"
              placeholder="root 或 you@example.com"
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
            <Label htmlFor="password">密码</Label>
            <button
              type="button"
              onClick={() => toast('密码重置将在 M2 邮件服务接入后开放')}
              className="text-[11.5px] text-fg-tertiary transition-colors hover:text-fg-secondary"
            >
              忘记密码？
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
          {isSubmitting ? '登录中…' : '登录'}
          {!isSubmitting && <ArrowRight className="size-4" />}
        </Button>
      </form>

      <div className="mt-5 text-center text-[12.5px] text-fg-tertiary">
        还没有账号？{' '}
        <Link
          to="/register"
          className="font-medium text-primary underline-offset-2 hover:underline"
        >
          创建账号
        </Link>
      </div>

      <div className="mt-8 rounded-card border border-border/70 bg-white/[0.02] px-3.5 py-2.5 text-center text-[11px] leading-relaxed text-fg-tertiary">
        管理员账号由部署时的 <span className="font-mono">INIT_ROOT_*</span>{' '}
        环境变量创建
      </div>
    </AuthLayout>
  )
}