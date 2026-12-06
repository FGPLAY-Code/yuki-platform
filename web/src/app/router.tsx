import { lazy, Suspense } from 'react'
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  useLocation,
} from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/stores/auth'
import { AuthLoading } from '@/components/shared/auth-loading'
import { AppShell } from '@/components/layout/app-shell'
import { LoginPage } from '@/features/auth/login-page'
import { RegisterPage } from '@/features/auth/register-page'
import { DashboardPage } from '@/features/dashboard/dashboard-page'
import { KeysPage } from '@/features/keys/keys-page'
import { LogsPage } from '@/features/logs/logs-page'
import { TidePlanPage } from '@/features/tide-plan/tide-plan-page'
import { PricingPage } from '@/features/pricing/pricing-page'
import { DocsPage } from '@/features/docs/docs-page'
import { BillingPage } from '@/features/billing/billing-page'
import { SettingsPage } from '@/features/settings/settings-page'
import { NotFoundPage } from '@/features/misc/not-found-page'

/** 管理区独立 chunk，与普通用户首屏隔离（ADR 5） */
const AdminOverviewPage = lazy(() =>
  import('@/features/admin/overview-page').then((m) => ({
    default: m.AdminOverviewPage,
  })),
)
const AdminUsersPage = lazy(() =>
  import('@/features/admin/users-page').then((m) => ({
    default: m.AdminUsersPage,
  })),
)
const AdminChannelsPage = lazy(() =>
  import('@/features/admin/channels-page').then((m) => ({
    default: m.AdminChannelsPage,
  })),
)
const AdminPricingPage = lazy(() =>
  import('@/features/admin/pricing-page').then((m) => ({
    default: m.AdminPricingPage,
  })),
)
const AdminMarginPage = lazy(() =>
  import('@/features/admin/margin-page').then((m) => ({
    default: m.AdminMarginPage,
  })),
)
const AdminRedemptionsPage = lazy(() =>
  import('@/features/admin/redemptions-page').then((m) => ({
    default: m.AdminRedemptionsPage,
  })),
)
const AdminLogsPage = lazy(() =>
  import('@/features/admin/logs-page').then((m) => ({
    default: m.AdminLogsPage,
  })),
)
const AdminSettingsPage = lazy(() =>
  import('@/features/admin/settings-page').then((m) => ({
    default: m.AdminSettingsPage,
  })),
)

function RequireAuth() {
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  const location = useLocation()

  if (status === 'loading') return <AuthLoading />
  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }
  return <AppShell />
}

function RequireAdmin() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  if (status === 'loading') return <AuthLoading />
  if (user?.role !== 'admin') {
    return <Navigate to="/dashboard" replace />
  }
  return (
    <Suspense
      fallback={
        <div className="flex h-64 items-center justify-center text-[12.5px] text-fg-tertiary">
          {t('loading.adminModule')}
        </div>
      }
    >
      <Outlet />
    </Suspense>
  )
}

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  {
    path: '/',
    element: <RequireAuth />,
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      { path: 'dashboard', element: <DashboardPage /> },
      { path: 'keys', element: <KeysPage /> },
      { path: 'logs', element: <LogsPage /> },
      { path: 'tide-plan', element: <TidePlanPage /> },
      { path: 'pricing', element: <PricingPage /> },
      { path: 'docs', element: <DocsPage /> },
      { path: 'billing', element: <BillingPage /> },
      { path: 'settings', element: <SettingsPage /> },
      {
        path: 'admin',
        element: <RequireAdmin />,
        children: [
          { index: true, element: <Navigate to="/admin/overview" replace /> },
          { path: 'overview', element: <AdminOverviewPage /> },
          { path: 'users', element: <AdminUsersPage /> },
          { path: 'channels', element: <AdminChannelsPage /> },
          { path: 'pricing', element: <AdminPricingPage /> },
          { path: 'margin', element: <AdminMarginPage /> },
          { path: 'redemptions', element: <AdminRedemptionsPage /> },
          { path: 'logs', element: <AdminLogsPage /> },
          { path: 'settings', element: <AdminSettingsPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
])