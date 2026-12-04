import { motion } from 'motion/react'
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import clsx from 'clsx'
import { useFix } from '../../store/fix'
import { useUi } from '../../store/ui'
import { MapMarker } from '../../map/MapMarker'
import { formatCoord, formatDistance } from '../../lib/geo'
import { Kbd } from '../../components/ui'

/**
 * Proof-reader's marks for the selected correction: a hand-drawn ring around the original
 * position and an annotation slip pinned to the suggested one.
 */
export function CorrectionCallout() {
  const mode = useUi((s) => s.mode)
  const { phase, corrections, decisions, selectedId, select, decide } = useFix()
  if (mode !== 'fix' || phase !== 'review') return null
  const idx = corrections.findIndex((c) => c.locationId === selectedId)
  const c = corrections[idx]
  if (!c) return null
  const decision = decisions[c.locationId] ?? 'pending'
  const go = (d: number) => select(corrections[(idx + d + corrections.length) % corrections.length].locationId)
  const ink = decision === 'accepted' ? 'text-ok' : decision === 'rejected' ? 'text-bad' : 'text-mark'

  return (
    <>
      {/* Ring around the original position, drawn like a pen stroke */}
      <MapMarker lat={c.from.lat} lon={c.from.lon} zIndex={4}>
        <svg key={c.locationId} width="46" height="46" viewBox="0 0 46 46" className={clsx('pointer-events-none', decision === 'rejected' ? 'text-bad' : 'text-mark')} aria-hidden>
          <path
            className="pen-draw"
            d="M24.5 4.5c9.6.4 17.2 8 16.9 18.1-.3 10.4-8.6 18.4-18.6 18.1C12.6 40.4 4.6 32.4 4.9 22.3 5.2 12.6 13 5.3 22.4 5.6c4.1.1 7.8 1.6 10.6 4"
            fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"
          />
        </svg>
      </MapMarker>
      <MapMarker lat={c.from.lat} lon={c.from.lon} anchor="top" offset={[0, 24]}>
        <span className="pointer-events-none cond bg-paper px-1 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-ink-2">was here</span>
      </MapMarker>

      {/* Annotation slip at the suggested position */}
      <MapMarker lat={c.to.lat} lon={c.to.lon} anchor="bottom-left" offset={[10, -10]} zIndex={10} className="max-[900px]:hidden">
        <motion.div
          key={c.locationId}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="relative w-[272px] text-left"
          data-testid="correction-callout"
        >
          {/* leader line from the slip's corner down to the suggested point */}
          <svg className={clsx('absolute -bottom-[10px] -left-[10px]', ink)} width="12" height="12" aria-hidden>
            <line x1="1" y1="11" x2="11" y2="1" stroke="currentColor" strokeWidth="1.2" />
          </svg>
          <div className="paper border border-ink shadow-[3px_3px_0_0_var(--rule)]">
            <div className="flex items-center justify-between border-b border-rule px-3 py-1.5">
              <span className={clsx('cond text-[11px] font-semibold uppercase tracking-[0.1em]', ink)}>
                Correction {String(idx + 1).padStart(2, '0')}/{String(corrections.length).padStart(2, '0')}
              </span>
              <span className="flex">
                <button onClick={() => go(-1)} className="p-0.5 text-ink-3 hover:text-ink" aria-label="Previous correction"><ChevronLeft className="size-4" /></button>
                <button onClick={() => go(1)} className="p-0.5 text-ink-3 hover:text-ink" aria-label="Next correction"><ChevronRight className="size-4" /></button>
              </span>
            </div>
            <div className="px-3 pb-3 pt-2">
              <p className="cond truncate text-[17px] font-semibold leading-tight text-ink">{c.name}</p>
              <dl className="mt-2 grid grid-cols-[auto_1fr_auto] items-baseline gap-x-2 gap-y-0.5 font-mono text-[11px]">
                <dt className="text-ink-3">was</dt>
                <dd className="text-ink-3 line-through decoration-bad/70 tabular">{formatCoord(c.from.lat)}, {formatCoord(c.from.lon)}</dd>
                <dd className="row-span-2 self-center pl-1 text-right">
                  <span className={clsx('cond block text-[19px] font-semibold leading-none tabular', ink)}>{formatDistance(c.distance)}</span>
                  <span className="text-[10px] text-ink-3">moved</span>
                </dd>
                <dt className="text-ink-3">now</dt>
                <dd className="text-ink tabular">{formatCoord(c.to.lat)}, {formatCoord(c.to.lon)}</dd>
              </dl>
              <div className="mt-3 grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => decide(c.locationId, 'accepted')}
                  aria-pressed={decision === 'accepted'}
                  className={clsx('cond flex h-8 items-center justify-center gap-1.5 border text-[13px] font-semibold transition-colors',
                    decision === 'accepted' ? 'border-ok bg-ok text-paper' : 'border-ok/60 text-ok hover:bg-ok/8')}
                >
                  <Check className="size-3.5" />Accept <Kbd>A</Kbd>
                </button>
                <button
                  onClick={() => decide(c.locationId, 'rejected')}
                  aria-pressed={decision === 'rejected'}
                  className={clsx('cond flex h-8 items-center justify-center gap-1.5 border text-[13px] font-semibold transition-colors',
                    decision === 'rejected' ? 'border-bad bg-bad text-paper' : 'border-bad/60 text-bad hover:bg-bad/8')}
                >
                  <X className="size-3.5" />Reject <Kbd>R</Kbd>
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </MapMarker>
    </>
  )
}
