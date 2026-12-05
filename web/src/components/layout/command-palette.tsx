import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Command } from 'cmdk'
import {
  ArrowRight,
  Boxes,
  KeyRound,
  Search,
  Sparkles,
  Wallet,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useUIStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { endpoints } from '@/lib/api'
import { modelMeta, providerLabel } from '@/lib/model-meta'
import { navGroups } from '@/lib/nav'
import { formatUSD } from '@/lib/format'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { ModelBadge } from '@/components/shared/model-badge'

export function CommandPalette() {
  const { t } = useTranslation()
  const open = useUIStore((s) => s.commandOpen)
  const setOpen = useUIStore((s) => s.setCommandOpen)
  const navigate = useNavigate()
  const isAdmin = useAuthStore((state) => state.user?.role === 'admin')
  const pricingQuery = useQuery({
    queryKey: ['pricing', 'public'],
    queryFn: endpoints.publicPricing,
    staleTime: 120_000,
  })
  const modelItems = (pricingQuery.data?.items ?? []).slice(0, 6)

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(!open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, setOpen])

  function run(to: string) {
    setOpen(false)
    navigate(to)
  }

  const pages = navGroups
    .filter((group) => group.key !== 'management' || isAdmin)
    .flatMap((group) => group.items)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="max-w-[560px] gap-0 overflow-hidden rounded-card border-border/80 p-0 shadow-flyout"
        showClose={false}
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">
          {t('commandPalette.title')}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {t('commandPalette.description')}
        </DialogDescription>
        <Command
          shouldFilter
          loop
          className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.1em] [&_[cmdk-group-heading]]:text-fg-tertiary"
        >
          <div className="flex items-center gap-2.5 border-b border-border/70 px-3.5">
            <Search className="size-4 text-fg-tertiary" />
            <Command.Input
              autoFocus
              placeholder={t('commandPalette.searchPlaceholder')}
              className="h-12 flex-1 bg-transparent text-[14px] text-fg outline-none placeholder:text-fg-tertiary"
            />
            <kbd className="rounded-[3px] border border-border bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-fg-tertiary">
              Esc
            </kbd>
          </div>

          <Command.List className="max-h-[380px] overflow-y-auto overflow-x-hidden p-2">
            <Command.Empty className="py-10 text-center text-[13px] text-fg-tertiary">
              {t('commandPalette.empty')}
            </Command.Empty>

            <Command.Group heading={t('commandPalette.pagesGroup')}>
              {pages.map((page) => {
                const Icon = page.icon
                return (
                  <Command.Item
                    key={page.to}
                    value={`${t('commandPalette.pagesGroup')} ${page.key} ${page.to}`}
                    onSelect={() => run(page.to)}
                    className="flex h-9 cursor-default select-none items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] text-fg-secondary data-[selected=true]:bg-white/[0.06] data-[selected=true]:text-fg"
                  >
                    <Icon className="size-4 text-fg-tertiary" />
                    <span className="flex-1">{t(`nav.${page.key}`)}</span>
                    <ArrowRight className="size-3 text-fg-tertiary" />
                  </Command.Item>
                )
              })}
            </Command.Group>

            <Command.Group heading={t('commandPalette.modelsGroup')}>
              {modelItems.map((item) => {
                const meta = modelMeta(item.modelName)
                return (
                  <Command.Item
                    key={item.modelName}
                    value={`${t('commandPalette.modelsGroup')} ${meta.displayName} ${meta.provider} ${providerLabel(meta.provider)}`}
                    onSelect={() => run('/pricing')}
                    className="flex h-9 cursor-default select-none items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] text-fg-secondary data-[selected=true]:bg-white/[0.06] data-[selected=true]:text-fg"
                  >
                    <Boxes className="size-4 text-fg-tertiary" />
                    <ModelBadge
                      name={meta.displayName}
                      provider={meta.provider}
                    />
                    <span className="ml-auto font-mono text-[11px] tabular text-fg-tertiary">
                      {formatUSD(item.modelRatio * 2)} / 1M
                    </span>
                  </Command.Item>
                )
              })}
            </Command.Group>

            <Command.Group heading={t('commandPalette.actionsGroup')}>
              <Command.Item
                value={t('commandPalette.createKey')}
                onSelect={() => run('/keys?new=1')}
                className="flex h-9 cursor-default select-none items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] text-fg-secondary data-[selected=true]:bg-white/[0.06] data-[selected=true]:text-fg"
              >
                <KeyRound className="size-4 text-fg-tertiary" />
                {t('commandPalette.createKey')}
              </Command.Item>
              <Command.Item
                value={t('commandPalette.redeemQuota')}
                onSelect={() => run('/billing')}
                className="flex h-9 cursor-default select-none items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] text-fg-secondary data-[selected=true]:bg-white/[0.06] data-[selected=true]:text-fg"
              >
                <Wallet className="size-4 text-fg-tertiary" />
                {t('commandPalette.redeemQuota')}
              </Command.Item>
              <Command.Item
                value={t('commandPalette.browsePricing')}
                onSelect={() => run('/pricing')}
                className="flex h-9 cursor-default select-none items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] text-fg-secondary data-[selected=true]:bg-white/[0.06] data-[selected=true]:text-fg"
              >
                <Sparkles className="size-4 text-fg-tertiary" />
                {t('commandPalette.browsePricing')}
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  )
}