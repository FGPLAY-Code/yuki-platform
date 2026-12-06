import { NavLink, useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { ArrowLeft, SlidersHorizontal } from 'lucide-react'
import { cn, trackReveal } from '@/lib/utils'
import {
  adminNav,
  consoleNav,
  resourceNav,
  settingsItem,
  type NavItem,
} from '@/lib/nav'
import { endpoints } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { useUIStore } from '@/stores/ui'
import { formatQuota } from '@/lib/format'
import { Avatar } from '@/components/shared/avatar'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

export function Sidebar() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const collapsed = useUIStore((s) => s.sidebarCollapsed)
  const selfQuery = useQuery({
    queryKey: ['self'],
    queryFn: endpoints.self,
    staleTime: 60_000,
  })
  const quota = selfQuery.data?.quota ?? user?.quota ?? 0

  if (!user) return null

  const isAdmin = user.role === 'admin'
  const adminMode = location.pathname.startsWith('/admin')

  function renderItem(item: NavItem) {
    const Icon = item.icon
    const label = t(`nav.${item.key}`)

    const link = (
      <NavLink
        key={item.to}
        to={item.to}
        onPointerMove={trackReveal}
        className={({ isActive }) =>
          cn(
            'reveal group relative flex h-10 items-center gap-3 rounded-control px-3 text-[13.5px] text-fg-secondary',
            'transition-colors duration-150 hover:bg-white/[0.05] hover:text-fg',
            isActive && 'bg-primary-subtle text-fg',
            collapsed && 'justify-center px-0',
          )
        }
      >
        {({ isActive }) => (
          <>
            {isActive && !collapsed && (
              <motion.span
                layoutId="sidebar-active-indicator"
                className="absolute inset-y-2 left-0 w-[2.5px] rounded-full bg-gradient-to-b from-accent via-primary to-info"
                transition={{ type: 'spring', stiffness: 520, damping: 40 }}
              />
            )}
            <Icon
              className={cn(
                'size-[18px] shrink-0 transition-colors',
                isActive ? 'text-primary' : 'text-fg-tertiary group-hover:text-fg-secondary',
              )}
              strokeWidth={1.8}
            />
            {!collapsed && <span className="truncate">{label}</span>}
          </>
        )}
      </NavLink>
    )

    if (!collapsed) return link
    return (
      <Tooltip key={item.to}>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    )
  }

  function groupLabel(label: string) {
    if (collapsed) return <div className="mx-3 my-2 h-px bg-border/70" />
    return (
      <div className="px-3 pb-1.5 pt-4 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-fg-tertiary">
        {label}
      </div>
    )
  }

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-border/70 bg-bg-layer/70',
        'transition-[width] duration-200 ease-out',
        collapsed ? 'w-14' : 'w-60',
      )}
    >
      <nav className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-3 pt-1 no-scrollbar">
        {adminMode ? (
          <>
            <div className="flex items-center gap-2 px-3 py-3">
              {!collapsed && (
                <span className="text-[12px] font-medium text-fg-secondary">
                  {t('nav.management')}
                </span>
              )}
            </div>
            <div className="space-y-0.5">{adminNav.map(renderItem)}</div>
            <div
              className={cn('my-3 h-px bg-border/70', collapsed ? 'mx-3' : 'mx-2')}
            />
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className={cn(
                  'flex h-10 w-full items-center gap-3 rounded-control px-3 text-[13.5px] text-fg-secondary transition-colors hover:bg-white/[0.05] hover:text-fg',
                  collapsed && 'justify-center px-0',
                )}
              >
                <ArrowLeft className="size-[18px] shrink-0 text-fg-tertiary" strokeWidth={1.8} />
                {!collapsed && <span>{t('nav.backToConsole')}</span>}
              </button>
            </div>
          </>
        ) : (
          <>
            {groupLabel(t('nav.console'))}
            <div className="space-y-0.5">{consoleNav.map(renderItem)}</div>
            {groupLabel(t('nav.resources'))}
            <div className="space-y-0.5">{resourceNav.map(renderItem)}</div>
            {groupLabel(t('nav.account'))}
            <div className="space-y-0.5">{renderItem(settingsItem)}</div>
          </>
        )}
      </nav>

      <div className="border-t border-border/60 p-2.5">
        {isAdmin && !adminMode && !collapsed && (
          <button
            type="button"
            onClick={() => navigate('/admin/overview')}
            className="mb-1 flex h-9 w-full items-center gap-2 rounded-control px-2.5 text-[12px] text-fg-tertiary transition-colors hover:bg-white/[0.04] hover:text-fg-secondary"
          >
            <SlidersHorizontal className="size-3.5" />
            {t('nav.adminConsole')}
          </button>
        )}
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="mx-auto flex size-9 items-center justify-center rounded-full transition-colors hover:bg-white/[0.05]"
                aria-label={user.username}
              >
                <Avatar name={user.username} size="sm" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">
              {user.username} · {formatQuota(quota)}
            </TooltipContent>
          </Tooltip>
        ) : (
          <div className="rounded-control border border-border/60 bg-bg-card/60 px-3 py-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] uppercase tracking-wide text-fg-tertiary">
                {t('nav.balance')}
              </span>
              <button
                type="button"
                onClick={() => navigate('/billing')}
                className="text-[10.5px] text-primary transition-opacity hover:opacity-80"
              >
                {t('nav.recharge')}
              </button>
            </div>
            <div className="mt-1 font-mono text-[15px] tabular text-fg">
              {formatQuota(quota)}
            </div>
            <div className="mt-2 flex items-center gap-2 border-t border-border/50 pt-2">
              <Avatar name={user.username} size="sm" />
              <span className="min-w-0 flex-1 truncate text-[12px] text-fg-secondary">
                {user.username}
              </span>
              {isAdmin && (
                <span className="rounded-tag border border-primary/20 bg-primary-subtle px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-primary">
                  Admin
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}