import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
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
import { getQuotaPerUnit } from '@/lib/format'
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
  const { t } = useTranslation('admin')
  const queryClient = useQueryClient()
  const [registration, setRegistration] = useState(true)
  const [maintenance, setMaintenance] = useState(false)
  const [giftQuota, setGiftQuota] = useState('1.00')
  const [concurrencyUser, setConcurrencyUser] = useState('1')
  const [rateLimitIP, setRateLimitIP] = useState('20/min')
  const [retryTimes, setRetryTimes] = useState('3')
  const [siteName, setSiteName] = useState('Yuki Platform')
  const [announcement, setAnnouncement] = useState('')
  const [retention, setRetention] = useState('180')

  const settingsQuery = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: endpoints.adminSettings,
  })

  const hydrated = useRef(false)
  useEffect(() => {
    const data = settingsQuery.data
    // 只在首次加载时回填；后台刷新不覆盖管理员正在编辑的表单。
    if (!data || hydrated.current) return
    hydrated.current = true
    setRegistration(data.register_enabled === 'true')
    setMaintenance(data.maintenance_mode === 'true')
    setGiftQuota(
      (Number(data.register_gift_quota ?? '0') / getQuotaPerUnit()).toFixed(2),
    )
    setConcurrencyUser(data.concurrency_user ?? '1')
    setRateLimitIP(data.rate_limit_ip ?? '20/min')
    setRetryTimes(data.retry_times ?? '3')
    setSiteName(data.site_name ?? 'Yuki Platform')
    setAnnouncement(data.announcement ?? '')
    setRetention(data.audit_retention_days ?? '180')
  }, [settingsQuery.data])

  const saveMutation = useMutation({
    mutationFn: () => {
      const gift = Number(giftQuota)
      if (giftQuota.trim() === '' || !Number.isFinite(gift) || gift < 0) {
        throw new Error(t('settings.error.giftInvalid'))
      }
      return endpoints.adminUpdateSettings({
        register_enabled: String(registration),
        register_gift_quota: String(
          Math.round((Number(giftQuota) || 0) * getQuotaPerUnit()),
        ),
        concurrency_user: concurrencyUser.trim() || '1',
        rate_limit_ip: rateLimitIP.trim() || '20/min',
        retry_times: retryTimes.trim() || '3',
        site_name: siteName.trim() || 'Yuki Platform',
        announcement,
        maintenance_mode: String(maintenance),
        audit_retention_days: retention,
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] })
      void queryClient.invalidateQueries({ queryKey: ['settings', 'public'] })
      toast.success(t('settings.toast.saved'), {
        description: t('settings.toast.savedDesc'),
      })
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const saveDisabled = saveMutation.isPending || settingsQuery.isLoading

  return (
    <>
      <PageHeader
        eyebrow={t('settings.eyebrow')}
        title={t('settings.title')}
        description={t('settings.description')}
        actions={
          <Button
            variant="primary"
            disabled={saveDisabled}
            onClick={() => saveMutation.mutate()}
          >
            <Save />
            {saveMutation.isPending ? t('settings.saving') : t('settings.save')}
          </Button>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card className="p-6">
          <SectionTitle
            icon={Ticket}
            title={t('settings.sections.register')}
            description={t('settings.sections.registerDesc')}
          />
          <div className="mt-5 space-y-4">
            <ToggleRow
              title={t('settings.registerEnabled')}
              description={t('settings.registerEnabledDesc')}
              checked={registration}
              onChange={setRegistration}
            />
            <Separator />
            <div>
              <Field
                label={t('settings.giftQuota')}
                hint={t('settings.giftQuotaHint')}
              >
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
            title={t('settings.sections.rateLimit')}
            description={t('settings.sections.rateLimitDesc')}
          />
          <div className="mt-5 grid grid-cols-2 gap-4">
            <Field
              label={t('settings.concurrencyUser')}
              hint={t('settings.concurrencyUserHint')}
            >
              <Input
                className="font-mono tabular"
                inputMode="numeric"
                value={concurrencyUser}
                onChange={(e) => setConcurrencyUser(e.target.value)}
              />
            </Field>
            <Field
              label={t('settings.rateLimitIP')}
              hint={t('settings.rateLimitIPHint')}
            >
              <Input
                className="font-mono tabular"
                value={rateLimitIP}
                onChange={(e) => setRateLimitIP(e.target.value)}
              />
            </Field>
            <Field
              label={t('settings.retryTimes')}
              hint={t('settings.retryTimesHint')}
            >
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
              {t('settings.rateLimitNotePrefix')}{' '}
              <code className="font-mono">Retry-After</code>{' '}
              {t('settings.rateLimitNoteSuffix')}
            </p>
          </div>
        </Card>

        <Card className="p-6 lg:col-span-2">
          <SectionTitle
            icon={Globe}
            title={t('settings.sections.site')}
            description={t('settings.sections.siteDesc')}
          />
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label={t('settings.siteName')}>
              <Input
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
              />
            </Field>
            <div className="hidden sm:block" />
            <Field
              label={t('settings.announcement')}
              className="sm:col-span-2"
              hint={t('settings.announcementHint')}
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
                {t('settings.maintenance')}
                {maintenance && (
                  <span className="flex items-center gap-1 text-[11.5px] text-warning">
                    <TriangleAlert className="size-3.5" />
                    {t('settings.maintenanceActive')}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11.5px] text-fg-tertiary">
                {t('settings.maintenanceDesc')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] text-fg-tertiary">
                {maintenance ? t('settings.usersBlocked') : t('settings.normal')}
              </span>
              <Switch checked={maintenance} onCheckedChange={setMaintenance} />
            </div>
          </div>
        </Card>

        <Card className="p-6 lg:col-span-2">
          <SectionTitle
            icon={ShieldAlert}
            title={t('settings.sections.security')}
            description={t('settings.sections.securityDesc')}
          />
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field
              label={t('settings.retention')}
              hint={t('settings.retentionHint')}
            >
              <Select value={retention} onValueChange={setRetention}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="90">{t('settings.retention90')}</SelectItem>
                  <SelectItem value="180">{t('settings.retention180')}</SelectItem>
                  <SelectItem value="365">{t('settings.retention365')}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <div className="flex items-end pb-1">
              <p className="text-[11.5px] leading-relaxed text-fg-tertiary">
                {t('settings.securityNote')}
              </p>
            </div>
          </div>
        </Card>
      </div>

      <div className="mt-4 flex items-center justify-between rounded-card border border-border/70 bg-bg-card/40 px-4 py-3">
        <span className="text-[11.5px] text-fg-tertiary">
          {t('settings.footerNote')}
        </span>
        <Button
          variant="primary"
          size="sm"
          disabled={saveDisabled}
          onClick={() => saveMutation.mutate()}
        >
          <Save className="size-3.5" />
          {saveMutation.isPending ? t('settings.saving') : t('settings.save')}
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