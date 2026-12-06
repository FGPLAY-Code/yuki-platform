import {
  Activity,
  BarChart3,
  BookOpen,
  Boxes,
  Gauge,
  KeyRound,
  LayoutDashboard,
  Network,
  Percent,
  Settings,
  SlidersHorizontal,
  Tags,
  Ticket,
  Users,
  Wallet,
  Waves,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  key: string
  to: string
  icon: LucideIcon
  admin?: boolean
}

/** 用户控制台：只放「接入与消费」相关入口，避免中转站式的管理面板感。 */
export const consoleNav: NavItem[] = [
  { key: 'overview', to: '/dashboard', icon: LayoutDashboard },
  { key: 'keys', to: '/keys', icon: KeyRound },
  { key: 'logs', to: '/logs', icon: BarChart3 },
  // Tide Plan 是订阅套餐入口：先占位一个页面分区，排版另行设计。
  { key: 'tidePlan', to: '/tide-plan', icon: Waves },
  { key: 'billing', to: '/billing', icon: Wallet },
]

/** 资源与文档：帮助开发者理解模型和接入方式。 */
export const resourceNav: NavItem[] = [
  { key: 'pricing', to: '/pricing', icon: Boxes },
  { key: 'docs', to: '/docs', icon: BookOpen },
]

/** 管理控制台独立成组，只在 /admin 下展示。 */
export const adminNav: NavItem[] = [
  { key: 'adminOverview', to: '/admin/overview', icon: Gauge, admin: true },
  { key: 'adminUsers', to: '/admin/users', icon: Users, admin: true },
  { key: 'adminChannels', to: '/admin/channels', icon: Network, admin: true },
  { key: 'adminPricing', to: '/admin/pricing', icon: Tags, admin: true },
  { key: 'adminMargin', to: '/admin/margin', icon: Percent, admin: true },
  { key: 'adminRedemptions', to: '/admin/redemptions', icon: Ticket, admin: true },
  { key: 'adminLogs', to: '/admin/logs', icon: Activity, admin: true },
  { key: 'adminSettings', to: '/admin/settings', icon: SlidersHorizontal, admin: true },
]

export const settingsItem: NavItem = {
  key: 'settings',
  to: '/settings',
  icon: Settings,
}

export const navGroups: { key: 'console' | 'resources' | 'management'; items: NavItem[] }[] = [
  { key: 'console', items: consoleNav },
  { key: 'resources', items: resourceNav },
  { key: 'management', items: adminNav },
]