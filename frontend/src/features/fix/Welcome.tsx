import { AnimatePresence, motion } from 'motion/react'
import { AlertCircle } from 'lucide-react'
import { DbPicker } from './DbPicker'
import { useData } from '../../store/data'
import { useFix } from '../../store/fix'
import { useUi } from '../../store/ui'
import { SectionTitle } from '../../components/ui'
import { SidePanel, StepRuler } from '../../components/SidePanel'

export function announceLoaded() {
  const ds = useData.getState().original
  if (!ds) return
  useFix.getState().reset()
  useUi.getState().toast({ tone: 'success', title: `Loaded ${ds.fileName}`, message: `${ds.routes.length} routes · ${ds.stops.size} unique stops` })
}

export function Welcome() {
  const loadError = useData((s) => s.loadError)

  return (
    <SidePanel
      panelKey="welcome"
      label="Get started"
      eyebrow={<StepRuler step={1} />}
      title={<>Clean up bus routes,<br />stop by stop.</>}
      footer={
        <p className="font-mono text-[11px] leading-relaxed text-ink-3">
          Database reads are read-only. Nothing is exported until you accept it.
        </p>
      }
    >
      <p className="text-[14px] leading-relaxed text-ink-2">
        Pick a district to plot its routes from the database. Misplaced stops get marked with a
        suggested position, and stop order is checked against GPS trips. You proof every change.
      </p>

      <div className="mt-6">
        <SectionTitle n="1">Routes from the database</SectionTitle>
        <DbPicker />
      </div>

      <AnimatePresence>
        {loadError && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
            role="alert"
          >
            <div className="mt-3 flex gap-2.5 border-l-2 border-bad py-1 pl-3 text-sm">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
              <div>
                <p className="font-medium text-ink">{loadError.message}</p>
                {loadError.hint && <p className="mt-0.5 text-ink-2">{loadError.hint}</p>}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </SidePanel>
  )
}
