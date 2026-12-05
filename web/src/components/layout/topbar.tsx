import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bell,
  BookOpen,
  ChevronDown,
  LogOut,
  Moon,
  PanelLeft,
  Search,
  Settings,
  Sun,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useUIStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { useThemeStore } from '@/stores/theme'
import { endpoints } from '@/lib/api'
import { Logo } from '@/components/shared/logo'
import { Avatar } from '@/components/shared/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { StatusDot } from '@/components/shared/status-dot'
import { useEventStream } from '@/lib/use-event-stream'

const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'

export function Topbar() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const collapsed = useUIStore((s) => s.sidebarCollapsed)
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const setCommandOpen = useUIStore((s) => s.setCommandOpen)
  const user = useAuthStore((s) => s.user)
  const theme = useThemeStore((s) => s.theme)
  const setTheme = useThemeStore((s) => s.setTheme)
  useEventStream(user?.role === 'admin')
  const logout = useAuthStore((s) => s.logout)
  const queryClient = useQueryClient()

  const alertsQuery = useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: endpoints.adminStats,
    enabled: user?.role === 'admin',
    staleTime: 60_000,
  })
  const alerts = alertsQuery.data?.alerts ?? []

  async function handleLogout() {
    await logout()
    queryClient.clear()
    navigate('/login', { replace: true })
    toast.success(t('topbar.logoutSuccess'))
  }

  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border/60 bg-bg-layer/80 px-3 backdrop-blur-xl">
      <div
        className={cn(
          'flex shrink-0 items-center transition-[width] duration-200',
          collapsed ? 'w-9 justify-center' : 'w-[230px] pl-1.5',
        )}
      >
        <Logo collapsed={collapsed} />
      </div>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleSidebar}
            aria-label={t('topbar.toggleSidebar')}
          >
            <PanelLeft className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {collapsed
            ? t('topbar.expandSidebar')
            : t('topbar.collapseSidebar')}
        </TooltipContent>
      </Tooltip>

      <div className="flex flex-1 justify-center px-2">
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="flex h-9 w-full max-w-[460px] items-center gap-2 rounded-control border border-border/80 bg-bg-input/70 px-3 text-[12.5px] text-fg-tertiary transition-colors hover:border-border-strong hover:text-fg-secondary focus-ring"
        >
          <Search className="size-3.5" />
          <span className="flex-1 truncate text-left">
            {t('common.searchPlaceholder')}
          </span>
          <kbd className="rounded-[3px] border border-border bg-white/[0.03] px-1 py-0.5 font-mono text-[10px] text-fg-tertiary">
            {shortcut}
          </kbd>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          variant="ghost"
          size="sm"
          className="hidden md:inline-flex"
          onClick={() => navigate('/docs')}
        >
          <BookOpen className="size-4" />
          {t('nav.docs')}
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('common.toggleTheme')}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? (
                <Sun className="size-4" />
              ) : (
                <Moon className="size-4" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('common.toggleTheme')}</TooltipContent>
        </Tooltip>

        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="relative"
              aria-label={t('common.notifications')}
            >
              <Bell className="size-4" />
              {alerts.length > 0 && (
                <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary ring-2 ring-bg-layer" />
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80 p-0">
            <div className="flex items-center justify-between border-b border-border/70 px-3.5 py-2.5">
              <span className="text-[13px] font-medium text-fg">
                {t('common.notifications')}
              </span>
              <span className="rounded-tag bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-fg-tertiary">
                {t('topbar.alertCount', { count: alerts.length })}
              </span>
            </div>
            <div className="max-h-80 overflow-y-auto p-1.5">
              {alerts.length === 0 && (
                <div className="px-3 py-8 text-center text-[12px] text-fg-tertiary">
                  {t('topbar.noAlerts')}
                </div>
              )}
              {alerts.map((alert, index) => (
                <div
                  key={`${alert.title}-${index}`}
                  className="rounded-[5px] px-2 py-2 transition-colors hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-2">
                    <StatusDot
                      tone={
                        alert.level === 'danger'
                          ? 'danger'
                          : alert.level === 'warning'
                            ? 'warning'
                            : 'info'
                      }
                    />
                    <span className="flex-1 truncate text-[12.5px] text-fg">
                      {alert.title}
                    </span>
                    <span className="font-mono text-[10.5px] text-fg-tertiary">
                      {alert.time}
                    </span>
                  </div>
                  <p className="mt-0.5 pl-3.5 text-[11.5px] leading-relaxed text-fg-tertiary">
                    {alert.detail}
                  </p>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                navigate('/admin/overview')
              }}
              className="block w-full border-t border-border/70 py-2 text-center text-[12px] text-fg-secondary transition-colors hover:bg-white/[0.03] hover:text-fg"
            >
              {t('topbar.viewAllAlerts')}
            </button>
          </PopoverContent>
        </Popover>

        <div className="mx-1.5 h-5 w-px bg-border/80" />

        {user && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex items-center gap-2 rounded-control py-1 pl-1 pr-1.5 transition-colors hover:bg-white/[0.05] focus-ring"
              >
                <Avatar name={user.username} size="sm" />
                <span className="hidden text-[12.5px] text-fg-secondary md:block">
                  {user.username}
                </span>
                <ChevronDown className="size-3 text-fg-tertiary" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56">
              <DropdownMenuLabel>
                <div className="text-[12.5px] font-medium text-fg">
                  {user.username}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-fg-tertiary">
                  {user.email}
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => navigate('/settings')}>
                <Settings />
                {t('nav.settings')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => navigate('/billing')}>
                <Wallet />
                {t('nav.billing')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => void handleLogout()}
                className="text-danger focus:bg-danger-subtle focus:text-danger"
              >
                <LogOut />
                {t('common.logout')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </header>
  )
}