import {
  Activity,
  Boxes,
  Gauge,
  KeyRound,
  LayoutDashboard,
  Network,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Tags,
  Ticket,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  key: string
  to: string
  icon: LucideIcon
  admin?: boolean
}

export const navGroups: { key: 'console' | 'management'; items: NavItem[] }[] = [
  {
    key: 'console',
    items: [
      { key: 'dashboard', to: '/dashboard', icon: LayoutDashboard },
      { key: 'playground', to: '/playground', icon: Sparkles },
      { key: 'keys', to: '/keys', icon: KeyRound },
      { key: 'logs', to: '/logs', icon: ScrollText },
      { key: 'pricing', to: '/pricing', icon: Boxes },
      { key: 'billing', to: '/billing', icon: Wallet },
    ],
  },
  {
    key: 'management',
    items: [
      { key: 'adminOverview', to: '/admin/overview', icon: Gauge, admin: true },
      { key: 'adminUsers', to: '/admin/users', icon: Users, admin: true },
      { key: 'adminChannels', to: '/admin/channels', icon: Network, admin: true },
      { key: 'adminPricing', to: '/admin/pricing', icon: Tags, admin: true },
      { key: 'adminRedemptions', to: '/admin/redemptions', icon: Ticket, admin: true },
      { key: 'adminLogs', to: '/admin/logs', icon: Activity, admin: true },
      {
        key: 'adminSettings',
        to: '/admin/settings',
        icon: SlidersHorizontal,
        admin: true,
      },
    ],
  },
]

export const pageRouteMap: Record<string, string> = {
  '/dashboard': 'dashboard',
  '/playground': 'playground',
  '/keys': 'keys',
  '/logs': 'logs',
  '/pricing': 'pricing',
  '/billing': 'billing',
  '/settings': 'settings',
  '/admin/overview': 'adminOverview',
  '/admin/users': 'adminUsers',
  '/admin/channels': 'adminChannels',
  '/admin/pricing': 'adminPricing',
  '/admin/redemptions': 'adminRedemptions',
  '/admin/logs': 'adminLogs',
  '/admin/settings': 'adminSettings',
}