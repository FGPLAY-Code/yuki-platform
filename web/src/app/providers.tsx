import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import '@/i18n'
import '@/stores/theme'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { useAuthStore } from '@/stores/auth'
import { setQuotaPerUnit } from '@/lib/format'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    void useAuthStore.getState().bootstrap()
  }, [])

  useEffect(() => {
    function onExpired() {
      useAuthStore.getState().setAnonymous()
      queryClient.clear()
    }
    window.addEventListener('yuki:session-expired', onExpired)
    return () => window.removeEventListener('yuki:session-expired', onExpired)
  }, [])

  // quota 换算率以后端配置为准：先按默认值渲染，拿到后刷新所有查询重算金额。
  useEffect(() => {
    let cancelled = false
    void fetch('/api/settings/public')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { quotaPerUnit?: number } | null) => {
        if (cancelled || !data?.quotaPerUnit) return
        setQuotaPerUnit(data.quotaPerUnit)
        void queryClient.invalidateQueries()
      })
      .catch(() => {
        // 离线/接口异常时保留默认换算率
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={260} skipDelayDuration={120}>
        {children}
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  )
}

export { queryClient }