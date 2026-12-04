import { useEffect } from 'react'
import { AnimatePresence, MotionConfig } from 'motion/react'
import { MapProvider } from './map/MapProvider'
import { MapScene } from './map/MapScene'
import { TopBar } from './features/shell/TopBar'
import { CompareSwitch, MapControls, MapFrame, SheetFooter, Toaster } from './features/shell/MapChrome'
import { CommandPalette, ShortcutsDialog } from './features/shell/CommandPalette'
import { ConnectSheet } from './features/connect/ConnectSheet'
import { Welcome } from './features/fix/Welcome'
import { FixPanel } from './features/fix/FixPanel'
import { CorrectionCallout } from './features/fix/CorrectionCallout'
import { OrderPanel } from './features/order/OrderPanel'
import { OrderMarkers } from './features/order/OrderMarkers'
import { JobsPanel } from './features/jobs/JobsPanel'
import { useSession } from './store/session'
import { useData } from './store/data'
import { useUi } from './store/ui'
import { useFix } from './store/fix'

export default function App() {
  const theme = useSession((s) => s.theme)
  const mode = useUi((s) => s.mode)
  const hasData = useData((s) => !!s.original)
  const running = useFix((s) => s.phase === 'running')

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1b1720' : '#f8f1f3')
  }, [theme])

  // Warn before leaving while a run is in progress.
  useEffect(() => {
    if (!running) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [running])

  const showWelcome = !hasData && mode !== 'jobs'

  return (
    <MotionConfig reducedMotion="user">
      <MapProvider>
        <MapScene />
        <MapFrame />
        <CorrectionCallout />
        <OrderMarkers />

        <a href="#main-panel" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:bg-mark focus:px-3 focus:py-2 focus:text-paper">
          Skip to panel
        </a>
        <TopBar />
        <main id="main-panel">
          <AnimatePresence initial={false}>
            {showWelcome ? (
              <Welcome key="welcome" />
            ) : mode === 'fix' ? (
              <FixPanel key="fix" />
            ) : mode === 'order' ? (
              <OrderPanel key="order" />
            ) : (
              <JobsPanel key="jobs" />
            )}
          </AnimatePresence>
        </main>
        <MapControls />
        <CompareSwitch />
        <SheetFooter />
        <Toaster />
        <ConnectSheet />
        <CommandPalette />
        <ShortcutsDialog />
      </MapProvider>
    </MotionConfig>
  )
}
