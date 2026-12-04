import { useEffect } from 'react'
import { useNavigate } from 'react-router'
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
import { modelMeta } from '@/lib/model-meta'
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
        <DialogTitle className="sr-only">命令面板</DialogTitle>
        <DialogDescription className="sr-only">
          快速跳转页面、搜索模型价格或执行快捷操作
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
              placeholder="搜索模型、页面或功能…"
              className="h-12 flex-1 bg-transparent text-[14px] text-fg outline-none placeholder:text-fg-tertiary"
            />
            <kbd className="rounded-[3px] border border-border bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-fg-tertiary">
              Esc
            </kbd>
          </div>

          <Command.List className="max-h-[380px] overflow-y-auto overflow-x-hidden p-2">
            <Command.Empty className="py-10 text-center text-[13px] text-fg-tertiary">
              没有匹配的结果
            </Command.Empty>

            <Command.Group heading="页面">
              {pages.map((page) => {
                const Icon = page.icon
                return (
                  <Command.Item
                    key={page.to}
                    value={`页面 ${page.key} ${page.to}`}
                    onSelect={() => run(page.to)}
                    className="flex h-9 cursor-default select-none items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] text-fg-secondary data-[selected=true]:bg-white/[0.06] data-[selected=true]:text-fg"
                  >
                    <Icon className="size-4 text-fg-tertiary" />
                    <span className="flex-1">{pageLabel(page.key)}</span>
                    <ArrowRight className="size-3 text-fg-tertiary" />
                  </Command.Item>
                )
              })}
            </Command.Group>

            <Command.Group heading="模型价格">
              {modelItems.map((item) => {
                const meta = modelMeta(item.modelName)
                return (
                  <Command.Item
                    key={item.modelName}
                    value={`模型 ${meta.displayName} ${meta.provider}`}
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

            <Command.Group heading="快捷操作">
              <Command.Item
                value="创建 API 密钥 key"
                onSelect={() => run('/keys?new=1')}
                className="flex h-9 cursor-default select-none items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] text-fg-secondary data-[selected=true]:bg-white/[0.06] data-[selected=true]:text-fg"
              >
                <KeyRound className="size-4 text-fg-tertiary" />
                创建 API 密钥
              </Command.Item>
              <Command.Item
                value="兑换额度 充值"
                onSelect={() => run('/billing')}
                className="flex h-9 cursor-default select-none items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] text-fg-secondary data-[selected=true]:bg-white/[0.06] data-[selected=true]:text-fg"
              >
                <Wallet className="size-4 text-fg-tertiary" />
                兑换额度
              </Command.Item>
              <Command.Item
                value="查看模型广场"
                onSelect={() => run('/pricing')}
                className="flex h-9 cursor-default select-none items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] text-fg-secondary data-[selected=true]:bg-white/[0.06] data-[selected=true]:text-fg"
              >
                <Sparkles className="size-4 text-fg-tertiary" />
                浏览模型广场
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

const pageLabels: Record<string, string> = {
  dashboard: '仪表盘',
  keys: 'API 密钥',
  logs: '用量日志',
  pricing: '模型广场',
  billing: '充值兑换',
  settings: '个人设置',
  adminOverview: '平台总览',
  adminUsers: '用户管理',
  adminChannels: '渠道管理',
  adminPricing: '计价管理',
  adminRedemptions: '兑换码',
  adminLogs: '平台流水',
  adminSettings: '站点设置',
}

function pageLabel(key: string) {
  return pageLabels[key] ?? key
}