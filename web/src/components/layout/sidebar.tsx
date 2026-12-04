import { NavLink, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Settings as SettingsIcon } from 'lucide-react'
import { cn, trackReveal } from '@/lib/utils'
import { navGroups } from '@/lib/nav'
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
  const settingsItem = { key: 'settings', to: '/settings', icon: SettingsIcon }

  function renderItem(item: { key: string; to: string; icon: typeof SettingsIcon }) {
    const Icon = item.icon
    const label = t(`nav.${item.key}`)

    const link = (
      <NavLink
        key={item.to}
        to={item.to}
        onPointerMove={trackReveal}
        className={({ isActive }) =>
          cn(
            'reveal group relative flex h-9 items-center gap-3 rounded-control px-3 text-[13.5px] text-fg-secondary',
            'transition-colors duration-150 hover:bg-white/[0.045] hover:text-fg',
            isActive && 'bg-primary-subtle text-fg hover:bg-primary-subtle',
            collapsed && 'justify-center px-0',
          )
        }
      >
        {({ isActive }) => (
          <>
            {isActive && (
              <span className="absolute inset-y-0 left-0 flex items-center">
                <motion.span
                  layoutId="sidebar-active-indicator"
                  className="h-4 w-[3px] rounded-full bg-accent"
                  transition={{ type: 'spring', stiffness: 520, damping: 40 }}
                />
              </span>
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

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-border/80 bg-bg-layer/90',
        'transition-[width] duration-200 ease-out',
        collapsed ? 'w-12' : 'w-60',
      )}
    >
      <nav className="flex-1 overflow-y-auto overflow-x-hidden px-2 pb-3 pt-3 no-scrollbar">
        {navGroups.map((group) => {
          if (group.key === 'management' && !isAdmin) return null
          return (
            <div key={group.key} className="mb-1">
              {!collapsed ? (
                <div className="px-3 pb-1.5 pt-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-fg-tertiary">
                  {t(`nav.${group.key}`)}
                </div>
              ) : (
                <div className="mx-auto my-2 h-px w-5 bg-border" />
              )}
              <div className="space-y-0.5">
                {group.items.map(renderItem)}
                {group.key === 'console' && (
                  <>
                    <div
                      className={cn(
                        'my-2 h-px bg-border/70',
                        collapsed ? 'mx-auto w-5' : 'mx-2',
                      )}
                    />
                    {renderItem(settingsItem)}
                  </>
                )}
              </div>
            </div>
          )
        })}
      </nav>

      <div className="border-t border-border/70 p-2">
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
          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="flex w-full items-center gap-2.5 rounded-control px-2 py-2 text-left transition-colors hover:bg-white/[0.04]"
          >
            <Avatar name={user.username} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12.5px] font-medium text-fg">
                {user.username}
              </div>
              <div className="font-mono text-[11px] tabular text-fg-tertiary">
                {formatQuota(quota)}
              </div>
            </div>
            {isAdmin && (
              <span className="rounded-tag border border-primary/20 bg-primary-subtle px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-wide text-primary">
                Admin
              </span>
            )}
          </button>
        )}
      </div>
    </aside>
  )
}