import { useLocation, useOutlet } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect } from 'react'
import { Topbar } from './topbar'
import { Sidebar } from './sidebar'
import { CommandPalette } from './command-palette'

export function AppShell() {
  const location = useLocation()
  const outlet = useOutlet()

  useEffect(() => {
    const scroller = document.getElementById('app-scroll')
    scroller?.scrollTo({ top: 0 })
  }, [location.pathname])

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <Topbar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main
          id="app-scroll"
          className="min-w-0 flex-1 overflow-y-auto scroll-smooth"
        >
          <div className="mx-auto w-full max-w-[1280px] px-5 py-6 sm:px-8 sm:py-8">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: [0.33, 0, 0.2, 1] }}
              >
                {outlet}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
      <CommandPalette />
    </div>
  )
}