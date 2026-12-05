import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import '@/i18n'
import '@/stores/theme'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { useAuthStore } from '@/stores/auth'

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