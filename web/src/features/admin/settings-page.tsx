import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Globe,
  Gauge,
  Save,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  TriangleAlert,
} from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/page-header'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { QUOTA_PER_USD } from '@/lib/format'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string
  hint?: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={className}>
      <Label>{label}</Label>
      <div className="mt-1.5">{children}</div>
      {hint && <p className="mt-1 text-[11px] text-fg-tertiary">{hint}</p>}
    </div>
  )
}

export function AdminSettingsPage() {
  const queryClient = useQueryClient()
  const [registration, setRegistration] = useState(true)
  const [maintenance, setMaintenance] = useState(false)
  const [giftQuota, setGiftQuota] = useState('1.00')
  const [rateLimitUser, setRateLimitUser] = useState('60/min')
  const [rateLimitIP, setRateLimitIP] = useState('20/min')
  const [retryTimes, setRetryTimes] = useState('3')
  const [siteName, setSiteName] = useState('Yuki Platform')
  const [announcement, setAnnouncement] = useState('')
  const [retention, setRetention] = useState('180')

  const settingsQuery = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: endpoints.adminSettings,
  })

  useEffect(() => {
    const data = settingsQuery.data
    if (!data) return
    setRegistration(data.register_enabled === 'true')
    setMaintenance(data.maintenance_mode === 'true')
    setGiftQuota(
      (Number(data.register_gift_quota ?? '0') / QUOTA_PER_USD).toFixed(2),
    )
    setRateLimitUser(data.rate_limit_user ?? '60/min')
    setRateLimitIP(data.rate_limit_ip ?? '20/min')
    setRetryTimes(data.retry_times ?? '3')
    setSiteName(data.site_name ?? 'Yuki Platform')
    setAnnouncement(data.announcement ?? '')
    setRetention(data.audit_retention_days ?? '180')
  }, [settingsQuery.data])

  const saveMutation = useMutation({
    mutationFn: () =>
      endpoints.adminUpdateSettings({
        register_enabled: String(registration),
        register_gift_quota: String(
          Math.round((Number(giftQuota) || 0) * QUOTA_PER_USD),
        ),
        rate_limit_user: rateLimitUser.trim() || '60/min',
        rate_limit_ip: rateLimitIP.trim() || '20/min',
        retry_times: retryTimes.trim() || '3',
        site_name: siteName.trim() || 'Yuki Platform',
        announcement,
        maintenance_mode: String(maintenance),
        audit_retention_days: retention,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] })
      void queryClient.invalidateQueries({ queryKey: ['settings', 'public'] })
      toast.success('站点设置已保存', {
        description: '配置已热更新，无需重启服务',
      })
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const saveDisabled = saveMutation.isPending || settingsQuery.isLoading

  return (
    <>
      <PageHeader
        eyebrow="管理 · 站点"
        title="站点设置"
        description="控制注册、赠送额度、限流与站点公告。所有变更即时生效并写入审计日志。"
        actions={
          <Button
            variant="primary"
            disabled={saveDisabled}
            onClick={() => saveMutation.mutate()}
          >
            <Save />
            {saveMutation.isPending ? '保存中…' : '保存设置'}
          </Button>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card className="p-6">
          <SectionTitle
            icon={Ticket}
            title="注册与额度"
            description="新用户进入平台的默认策略"
          />
          <div className="mt-5 space-y-4">
            <ToggleRow
              title="开放注册"
              description="关闭后仅管理员可创建账号"
              checked={registration}
              onChange={setRegistration}
            />
            <Separator />
            <div>
              <Field label="注册赠送额度" hint="新用户注册时一次性发放">
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-fg-tertiary">
                    $
                  </span>
                  <Input
                    className="pl-7 font-mono tabular"
                    value={giftQuota}
                    onChange={(e) => setGiftQuota(e.target.value)}
                  />
                </div>
              </Field>
            </div>
          </div>
        </Card>

        <Card className="p-6">
          <SectionTitle
            icon={Gauge}
            title="限流参数"
            description="保护上游与平台稳定性的默认阈值"
          />
          <div className="mt-5 grid grid-cols-2 gap-4">
            <Field label="单用户限流" hint="例如 60/min">
              <Input
                className="font-mono tabular"
                value={rateLimitUser}
                onChange={(e) => setRateLimitUser(e.target.value)}
              />
            </Field>
            <Field label="单 IP 限流" hint="例如 20/min">
              <Input
                className="font-mono tabular"
                value={rateLimitIP}
                onChange={(e) => setRateLimitIP(e.target.value)}
              />
            </Field>
            <Field label="上游重试次数" hint="5xx / 429 时切换渠道">
              <Input
                className="font-mono tabular"
                value={retryTimes}
                onChange={(e) => setRetryTimes(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-4 flex items-start gap-2 rounded-control border border-info/15 bg-info/[0.05] px-3 py-2">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-info" />
            <p className="text-[11px] leading-relaxed text-fg-tertiary">
              超限请求返回 429 并携带 <code className="font-mono">Retry-After</code>{' '}
              头；渠道维度的限流在渠道编辑中单独配置。
            </p>
          </div>
        </Card>

        <Card className="p-6 lg:col-span-2">
          <SectionTitle
            icon={Globe}
            title="站点信息"
            description="用户可见的品牌与公告"
          />
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label="站点名称">
              <Input
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
              />
            </Field>
            <div className="hidden sm:block" />
            <Field
              label="站点公告"
              className="sm:col-span-2"
              hint="支持纯文本，留空则不展示公告条"
            >
              <Textarea
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                className="min-h-20"
              />
            </Field>
          </div>

          <Separator className="my-5" />

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-[13px] text-fg">
                维护模式
                {maintenance && (
                  <span className="flex items-center gap-1 text-[11.5px] text-warning">
                    <TriangleAlert className="size-3.5" />
                    已开启
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11.5px] text-fg-tertiary">
                开启后非管理员的 /v1 模型请求返回 503，用于应急维护。
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] text-fg-tertiary">
                {maintenance ? '用户不可访问' : '正常运行'}
              </span>
              <Switch checked={maintenance} onCheckedChange={setMaintenance} />
            </div>
          </div>
        </Card>

        <Card className="p-6 lg:col-span-2">
          <SectionTitle
            icon={ShieldAlert}
            title="安全与合规"
            description="访问控制与日志保留策略"
          />
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label="审计日志保留" hint="M2 起按此策略归档（当前保留全部）">
              <Select value={retention} onValueChange={setRetention}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="90">90 天</SelectItem>
                  <SelectItem value="180">180 天</SelectItem>
                  <SelectItem value="365">365 天</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <div className="flex items-end pb-1">
              <p className="text-[11.5px] leading-relaxed text-fg-tertiary">
                注册邮箱域名白名单、两步验证等策略在 M2 提供。
              </p>
            </div>
          </div>
        </Card>
      </div>

      <div className="mt-4 flex items-center justify-between rounded-card border border-border/70 bg-bg-card/40 px-4 py-3">
        <span className="text-[11.5px] text-fg-tertiary">
          配置写入 PostgreSQL settings 表，保存后下一个请求立即生效
        </span>
        <Button
          variant="primary"
          size="sm"
          disabled={saveDisabled}
          onClick={() => saveMutation.mutate()}
        >
          <Save className="size-3.5" />
          {saveMutation.isPending ? '保存中…' : '保存设置'}
        </Button>
      </div>
    </>
  )
}

function SectionTitle({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof Globe
  title: string
  description: string
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 grid size-7 place-items-center rounded-[6px] border border-white/[0.06] bg-white/[0.03] text-fg-tertiary">
        <Icon className="size-3.5" />
      </span>
      <div>
        <h3 className="text-[14px] font-semibold text-fg">{title}</h3>
        <p className="mt-0.5 text-[11.5px] text-fg-tertiary">{description}</p>
      </div>
    </div>
  )
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string
  description: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <div className="text-[13px] text-fg">{title}</div>
        <div className="mt-0.5 text-[11.5px] text-fg-tertiary">{description}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  )
}