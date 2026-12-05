import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation, Trans } from 'react-i18next'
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
import { useThemeStore } from '@/stores/theme'
import { applyLanguage, type SupportedLanguage } from '@/i18n'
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
  const { t, i18n } = useTranslation('user')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const authUser = useAuthStore((s) => s.user)
  const theme = useThemeStore((s) => s.theme)
  const setTheme = useThemeStore((s) => s.setTheme)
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
      toast.success(t('settings.profile.saved'))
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
      toast.success(t('settings.password.saved'))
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
      setPasswordError(t('settings.password.errors.currentRequired'))
      return
    }
    if (newPassword.length < 8) {
      setPasswordError(t('settings.password.errors.tooShort'))
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t('settings.password.errors.mismatch'))
      return
    }
    setPasswordError('')
    passwordMutation.mutate()
  }

  return (
    <>
      <PageHeader
        title={t('settings.title')}
        description={t('settings.description')}
      />

      <Tabs defaultValue="profile" className="max-w-3xl">
        <TabsList>
          <TabsTrigger value="profile">
            <UserRound className="size-3.5" />
            {t('settings.tabs.profile')}
          </TabsTrigger>
          <TabsTrigger value="security">
            <ShieldCheck className="size-3.5" />
            {t('settings.tabs.security')}
          </TabsTrigger>
          <TabsTrigger value="preferences">
            <Palette className="size-3.5" />
            {t('settings.tabs.preferences')}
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
                  <Trans
                    ns="user"
                    i18nKey="settings.profile.joined"
                    values={{ date: formatDate(user.createdAt), group: user.group }}
                    components={{ group: <span className="uppercase" /> }}
                  />
                </div>
              </div>
              <div className="ml-auto">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => toast(t('settings.profile.avatarSoon'))}
                >
                  <Camera className="size-3.5" />
                  {t('settings.profile.changeAvatar')}
                </Button>
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <FormRow label={t('settings.profile.username')}>
                <Input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                />
              </FormRow>
              <FormRow
                label={t('settings.profile.email')}
                hint={t('settings.profile.emailHint')}
              >
                <Input
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </FormRow>
              <FormRow label={t('settings.profile.userId')}>
                <Input
                  defaultValue={`#${user.id}`}
                  disabled
                  className="font-mono"
                />
              </FormRow>
              <FormRow
                label={t('settings.profile.group')}
                hint={t('settings.profile.groupHint')}
              >
                <div className="flex h-9 items-center">
                  <Badge variant="primary" className="uppercase">
                    {user.group}
                  </Badge>
                  <span className="ml-2 text-[12px] text-fg-tertiary">
                    {t('settings.profile.groupNote')}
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
                {profileMutation.isPending
                  ? t('settings.profile.saving')
                  : t('settings.profile.save')}
              </Button>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="security" className="max-w-3xl space-y-4">
          <Card className="p-6">
            <h3 className="text-[15px] font-semibold text-fg">
              {t('settings.password.title')}
            </h3>
            <p className="mt-0.5 text-[12.5px] text-fg-secondary">
              {t('settings.password.description')}
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <FormRow label={t('settings.password.current')}>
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
              <FormRow
                label={t('settings.password.new')}
                hint={t('settings.password.hint')}
              >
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
              <FormRow label={t('settings.password.confirm')}>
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
                {passwordMutation.isPending
                  ? t('settings.password.updating')
                  : t('settings.password.update')}
              </Button>
            </div>
          </Card>

          <Card className="p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-[14px] font-medium text-fg">
                  {t('settings.security.twoFactor.title')}
                  <Badge variant="outline" size="sm">
                    M2
                  </Badge>
                </div>
                <p className="mt-1 max-w-lg text-[12px] text-fg-tertiary">
                  {t('settings.security.twoFactor.description')}
                </p>
              </div>
              <Switch disabled />
            </div>
            <Separator className="my-5" />
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-[14px] font-medium text-fg">
                  {t('settings.security.session.title')}
                </div>
                <p className="mt-1 text-[12px] text-fg-tertiary">
                  {t('settings.security.session.description')}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setLogoutOpen(true)}
              >
                <LogOut className="size-3.5" />
                {t('settings.security.session.logout')}
              </Button>
            </div>
          </Card>

          <Card className="border-danger/20 p-6">
            <h3 className="text-[14px] font-medium text-fg">
              {t('settings.security.danger.title')}
            </h3>
            <p className="mt-1 text-[12px] text-fg-tertiary">
              {t('settings.security.danger.description')}
            </p>
            <Button
              variant="danger"
              size="sm"
              className="mt-4"
              onClick={() => toast.error(t('settings.security.danger.toast'))}
            >
              {t('settings.security.danger.delete')}
            </Button>
          </Card>
        </TabsContent>

        <TabsContent value="preferences" className="max-w-3xl space-y-4">
          <Card className="p-6">
            <h3 className="text-[15px] font-semibold text-fg">
              {t('settings.preferences.interface.title')}
            </h3>
            <p className="mt-0.5 text-[12.5px] text-fg-secondary">
              {t('settings.preferences.interface.description')}
            </p>

            <div className="mt-5 space-y-5">
              <div className="flex items-center justify-between gap-6">
                <div className="flex items-start gap-3">
                  <Languages className="mt-0.5 size-4 text-fg-tertiary" />
                  <div>
                    <div className="text-[13px] text-fg">
                      {t('settings.preferences.language.title')}
                    </div>
                    <div className="text-[11.5px] text-fg-tertiary">
                      {t('settings.preferences.language.description')}
                    </div>
                  </div>
                </div>
                <Select
                  value={i18n.resolvedLanguage ?? 'zh-CN'}
                  onValueChange={(value) =>
                    applyLanguage(value as SupportedLanguage)
                  }
                >
                  <SelectTrigger
                    className="w-[180px]"
                    aria-label={t('settings.preferences.language.title')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="zh-CN">
                      {t('settings.preferences.language.zh')}
                    </SelectItem>
                    <SelectItem value="en-US">
                      {t('settings.preferences.language.en')}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Separator />

              <div className="flex items-center justify-between gap-6">
                <div className="flex items-start gap-3">
                  <Globe className="mt-0.5 size-4 text-fg-tertiary" />
                  <div>
                    <div className="text-[13px] text-fg">
                      {t('settings.preferences.timezone.title')}
                    </div>
                    <div className="text-[11.5px] text-fg-tertiary">
                      {t('settings.preferences.timezone.description')}
                    </div>
                  </div>
                </div>
                <Select defaultValue="utc8">
                  <SelectTrigger
                    className="w-[180px]"
                    aria-label={t('settings.preferences.timezone.title')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="utc8">
                      {t('settings.preferences.timezone.utc8')}
                    </SelectItem>
                    <SelectItem value="utc">UTC</SelectItem>
                    <SelectItem value="utc-5">
                      {t('settings.preferences.timezone.utcMinus5')}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Separator />

              <div className="flex items-center justify-between gap-6">
                <div className="flex items-start gap-3">
                  <Moon className="mt-0.5 size-4 text-fg-tertiary" />
                  <div>
                    <div className="flex items-center gap-2 text-[13px] text-fg">
                      {t('settings.preferences.theme.title')}
                      <Badge variant="outline" size="sm">
                        Dark / Light
                      </Badge>
                    </div>
                    <div className="text-[11.5px] text-fg-tertiary">
                      {t('settings.preferences.theme.description')}
                    </div>
                  </div>
                </div>
                <Select
                  value={theme}
                  onValueChange={(value) => setTheme(value as 'dark' | 'light')}
                >
                  <SelectTrigger
                    className="w-[180px]"
                    aria-label={t('settings.preferences.theme.title')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dark">
                      {t('settings.preferences.theme.dark')}
                    </SelectItem>
                    <SelectItem value="light">
                      {t('settings.preferences.theme.light')}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </Card>

          <Card className="p-6">
            <h3 className="text-[15px] font-semibold text-fg">
              {t('settings.preferences.notifications.title')}
            </h3>
            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between gap-6">
                <div>
                  <div className="text-[13px] text-fg">
                    {t('settings.preferences.notifications.lowBalance.title')}
                  </div>
                  <div className="text-[11.5px] text-fg-tertiary">
                    {t(
                      'settings.preferences.notifications.lowBalance.description',
                    )}
                  </div>
                </div>
                <Switch checked={emailAlert} onCheckedChange={setEmailAlert} />
              </div>
              <div className="flex items-center justify-between gap-6">
                <div>
                  <div className="text-[13px] text-fg">
                    {t('settings.preferences.notifications.channelStatus.title')}
                  </div>
                  <div className="text-[11.5px] text-fg-tertiary">
                    {t(
                      'settings.preferences.notifications.channelStatus.description',
                    )}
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
              {t('settings.preferences.shortcuts.before')}{' '}
              <kbd className="rounded-[3px] border border-border bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10.5px] text-fg-tertiary">
                Ctrl K
              </kbd>{' '}
              {t('settings.preferences.shortcuts.after')}
            </p>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={logoutOpen} onOpenChange={setLogoutOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('settings.logout.title')}</DialogTitle>
            <DialogDescription>
              {t('settings.logout.description')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setLogoutOpen(false)}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="danger-solid"
              onClick={() => {
                setLogoutOpen(false)
                void logout().then(() => {
                  queryClient.clear()
                  toast.success(t('settings.logout.success'))
                  navigate('/login', { replace: true })
                })
              }}
            >
              {t('settings.logout.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}