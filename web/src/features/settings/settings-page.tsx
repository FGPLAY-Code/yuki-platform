import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Camera,
  Globe,
  Keyboard,
  Languages,
  LogOut,
  Moon,
  Palette,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/page-header'
import { Avatar } from '@/components/shared/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useAuthStore } from '@/stores/auth'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { formatDate } from '@/lib/format'

function FormRow({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <div>
      <Label>{label}</Label>
      <div className="mt-1.5">{children}</div>
      {hint && <p className="mt-1.5 text-[11.5px] text-fg-tertiary">{hint}</p>}
    </div>
  )
}

export function SettingsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const authUser = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const applyUser = useAuthStore((s) => s.applyUser)
  const [logoutOpen, setLogoutOpen] = useState(false)
  const [emailAlert, setEmailAlert] = useState(true)
  const [channelAlert, setChannelAlert] = useState(true)
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')

  const selfQuery = useQuery({
    queryKey: ['self'],
    queryFn: endpoints.self,
    staleTime: 30_000,
  })
  const raw = selfQuery.data
  const user = authUser
    ? {
        ...authUser,
        username: raw?.username ?? authUser.username,
        email: raw?.email ?? authUser.email,
        quota: raw?.quota ?? authUser.quota,
        usedQuota: raw?.usedQuota ?? authUser.usedQuota,
        role: raw ? (raw.role >= 10 ? ('admin' as const) : ('user' as const)) : authUser.role,
        status: raw
          ? raw.status === 1
            ? ('active' as const)
            : ('banned' as const)
          : authUser.status,
      }
    : null

  useEffect(() => {
    if (!raw) return
    setUsername(raw.username)
    setEmail(raw.email ?? '')
  }, [raw])

  const profileMutation = useMutation({
    mutationFn: () => endpoints.updateSelf({ username, email }),
    onSuccess: (updated) => {
      applyUser(updated)
      void queryClient.invalidateQueries({ queryKey: ['self'] })
      toast.success('个人资料已保存')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const passwordMutation = useMutation({
    mutationFn: () =>
      endpoints.updateSelf({ currentPassword, newPassword }),
    onSuccess: () => {
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordError('')
      toast.success('密码已更新')
    },
    onError: (error) => {
      const message = errorMessage(error)
      setPasswordError(message)
      toast.error(message)
    },
  })

  if (!user) return null

  function savePassword() {
    if (!currentPassword) {
      setPasswordError('请输入当前密码')
      return
    }
    if (newPassword.length < 8) {
      setPasswordError('新密码至少 8 位，建议包含大小写与数字')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('两次输入的新密码不一致')
      return
    }
    setPasswordError('')
    passwordMutation.mutate()
  }

  return (
    <>
      <PageHeader
        title="个人设置"
        description="管理账号资料、安全选项与界面偏好。"
      />

      <Tabs defaultValue="profile" className="max-w-3xl">
        <TabsList>
          <TabsTrigger value="profile">
            <UserRound className="size-3.5" />
            个人资料
          </TabsTrigger>
          <TabsTrigger value="security">
            <ShieldCheck className="size-3.5" />
            账号安全
          </TabsTrigger>
          <TabsTrigger value="preferences">
            <Palette className="size-3.5" />
            偏好设置
          </TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="max-w-3xl space-y-4">
          <Card className="p-6">
            <div className="flex items-center gap-4 border-b border-border/60 pb-5">
              <Avatar name={user.username} size="lg" />
              <div>
                <div className="text-[14px] font-medium text-fg">
                  {user.username}
                </div>
                <div className="mt-0.5 text-[12px] text-fg-tertiary">
                  加入于 {formatDate(user.createdAt)} ·{' '}
                  <span className="uppercase">{user.group}</span> 分组
                </div>
              </div>
              <div className="ml-auto">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => toast('头像上传将在对象存储接入后开放')}
                >
                  <Camera className="size-3.5" />
                  更换头像
                </Button>
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <FormRow label="用户名">
                <Input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                />
              </FormRow>
              <FormRow label="邮箱" hint="修改后立即生效，可作为登录账号">
                <Input
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </FormRow>
              <FormRow label="用户 ID">
                <Input
                  defaultValue={`#${user.id}`}
                  disabled
                  className="font-mono"
                />
              </FormRow>
              <FormRow label="账号分组" hint="分组影响渠道路由与价格倍率">
                <div className="flex h-9 items-center">
                  <Badge variant="primary" className="uppercase">
                    {user.group}
                  </Badge>
                  <span className="ml-2 text-[12px] text-fg-tertiary">
                    标准倍率 · 全模型可用
                  </span>
                </div>
              </FormRow>
            </div>

            <div className="mt-6 flex justify-end border-t border-border/60 pt-4">
              <Button
                variant="primary"
                disabled={profileMutation.isPending}
                onClick={() => profileMutation.mutate()}
              >
                {profileMutation.isPending ? '保存中…' : '保存更改'}
              </Button>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="security" className="max-w-3xl space-y-4">
          <Card className="p-6">
            <h3 className="text-[15px] font-semibold text-fg">修改密码</h3>
            <p className="mt-0.5 text-[12.5px] text-fg-secondary">
              修改后请妥善保管新密码；其他设备在刷新会话后需要重新登录。
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <FormRow label="当前密码">
                <Input
                  type="password"
                  placeholder="••••••••"
                  value={currentPassword}
                  onChange={(event) => {
                    setCurrentPassword(event.target.value)
                    setPasswordError('')
                  }}
                />
              </FormRow>
              <div className="hidden sm:block" />
              <FormRow label="新密码" hint="至少 8 位，建议包含大小写与数字">
                <Input
                  type="password"
                  placeholder="••••••••"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value)
                    setPasswordError('')
                  }}
                />
              </FormRow>
              <FormRow label="确认新密码">
                <Input
                  type="password"
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value)
                    setPasswordError('')
                  }}
                />
              </FormRow>
            </div>
            {passwordError && (
              <p className="mt-3 text-[12px] text-danger">{passwordError}</p>
            )}
            <div className="mt-5 flex justify-end">
              <Button
                variant="primary"
                onClick={savePassword}
                disabled={passwordMutation.isPending}
              >
                {passwordMutation.isPending ? '更新中…' : '更新密码'}
              </Button>
            </div>
          </Card>

          <Card className="p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-[14px] font-medium text-fg">
                  两步验证
                  <Badge variant="outline" size="sm">
                    M2
                  </Badge>
                </div>
                <p className="mt-1 max-w-lg text-[12px] text-fg-tertiary">
                  使用 TOTP 应用为登录增加第二道验证。密钥与恢复码将在开启时一次性展示。
                </p>
              </div>
              <Switch disabled />
            </div>
            <Separator className="my-5" />
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-[14px] font-medium text-fg">当前会话</div>
                <p className="mt-1 text-[12px] text-fg-tertiary">
                  退出后将清除本地登录状态并吊销当前刷新令牌
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setLogoutOpen(true)}
              >
                <LogOut className="size-3.5" />
                退出登录
              </Button>
            </div>
          </Card>

          <Card className="border-danger/20 p-6">
            <h3 className="text-[14px] font-medium text-fg">危险区域</h3>
            <p className="mt-1 text-[12px] text-fg-tertiary">
              注销账号将删除你的密钥、日志与余额，操作不可恢复。管理员需先移交角色。
            </p>
            <Button
              variant="danger"
              size="sm"
              className="mt-4"
              onClick={() => toast.error('注销账号需要邮件二次确认，M2 开放')}
            >
              注销账号
            </Button>
          </Card>
        </TabsContent>

        <TabsContent value="preferences" className="max-w-3xl space-y-4">
          <Card className="p-6">
            <h3 className="text-[15px] font-semibold text-fg">界面</h3>
            <p className="mt-0.5 text-[12.5px] text-fg-secondary">
              偏好保存在本地浏览器，跟随设备生效。
            </p>

            <div className="mt-5 space-y-5">
              <div className="flex items-center justify-between gap-6">
                <div className="flex items-start gap-3">
                  <Languages className="mt-0.5 size-4 text-fg-tertiary" />
                  <div>
                    <div className="text-[13px] text-fg">语言</div>
                    <div className="text-[11.5px] text-fg-tertiary">
                      源语言为简体中文，en-US 文案覆盖中
                    </div>
                  </div>
                </div>
                <Select defaultValue="zh-CN">
                  <SelectTrigger className="w-[180px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="zh-CN">简体中文</SelectItem>
                    <SelectItem value="en-US" disabled>
                      English (US) · M2
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Separator />

              <div className="flex items-center justify-between gap-6">
                <div className="flex items-start gap-3">
                  <Globe className="mt-0.5 size-4 text-fg-tertiary" />
                  <div>
                    <div className="text-[13px] text-fg">时区</div>
                    <div className="text-[11.5px] text-fg-tertiary">
                      日志时间按所选时区展示，存储始终为 UTC
                    </div>
                  </div>
                </div>
                <Select defaultValue="utc8">
                  <SelectTrigger className="w-[180px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="utc8">UTC+8 · 北京时间</SelectItem>
                    <SelectItem value="utc">UTC</SelectItem>
                    <SelectItem value="utc-5">UTC−5 · 纽约</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Separator />

              <div className="flex items-center justify-between gap-6">
                <div className="flex items-start gap-3">
                  <Moon className="mt-0.5 size-4 text-fg-tertiary" />
                  <div>
                    <div className="flex items-center gap-2 text-[13px] text-fg">
                      主题
                      <Badge variant="outline" size="sm">
                        Dark only
                      </Badge>
                    </div>
                    <div className="text-[11.5px] text-fg-tertiary">
                      Light 主题以 token 覆盖组实现，M2 上线
                    </div>
                  </div>
                </div>
                <Select defaultValue="dark">
                  <SelectTrigger className="w-[180px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dark">深色（默认）</SelectItem>
                    <SelectItem value="light" disabled>
                      浅色 · M2
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </Card>

          <Card className="p-6">
            <h3 className="text-[15px] font-semibold text-fg">通知</h3>
            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between gap-6">
                <div>
                  <div className="text-[13px] text-fg">额度不足预警</div>
                  <div className="text-[11.5px] text-fg-tertiary">
                    余额低于 $1.00 时发送邮件提醒
                  </div>
                </div>
                <Switch checked={emailAlert} onCheckedChange={setEmailAlert} />
              </div>
              <div className="flex items-center justify-between gap-6">
                <div>
                  <div className="text-[13px] text-fg">渠道状态通知</div>
                  <div className="text-[11.5px] text-fg-tertiary">
                    上游渠道降级或不可用时通知（M2：WebSocket 推送）
                  </div>
                </div>
                <Switch
                  checked={channelAlert}
                  onCheckedChange={setChannelAlert}
                />
              </div>
            </div>
          </Card>

          <Card className="flex items-center gap-3 p-4">
            <Keyboard className="size-4 text-fg-tertiary" />
            <p className="text-[12px] text-fg-secondary">
              按下{' '}
              <kbd className="rounded-[3px] border border-border bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10.5px] text-fg-tertiary">
                Ctrl K
              </kbd>{' '}
              打开命令面板，快速跳转页面或搜索模型价格。
            </p>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={logoutOpen} onOpenChange={setLogoutOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>退出登录？</DialogTitle>
            <DialogDescription>
              当前会话的刷新令牌将被吊销，你需要重新登录才能继续使用控制台。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setLogoutOpen(false)}>
              取消
            </Button>
            <Button
              variant="danger-solid"
              onClick={() => {
                setLogoutOpen(false)
                void logout().then(() => {
                  queryClient.clear()
                  toast.success('已退出登录')
                  navigate('/login', { replace: true })
                })
              }}
            >
              确认退出
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}