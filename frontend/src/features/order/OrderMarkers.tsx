import clsx from 'clsx'
import { useData } from '../../store/data'
import { useOrder } from '../../store/order'
import { useUi } from '../../store/ui'
import { MapMarker } from '../../map/MapMarker'
import { validPermutation } from '../../map/MapScene'

/** Numbered pins for the selected route; moved stops turn amber with their new position. */
export function OrderMarkers() {
  const mode = useUi((s) => s.mode)
  const ds = useData((s) => s.corrected ?? s.original)
  const selectedRouteId = useData((s) => s.selectedRouteId)
  const results = useOrder((s) => s.results)
  const view = useOrder((s) => s.view)
  if (mode !== 'order' || !ds || !selectedRouteId) return null
  const route = ds.routes.find((r) => r.id === selectedRouteId)
  if (!route) return null

  const res = results[route.id]
  const ok = res?.status === 'done' && res.stopIds.join() === route.stops.map((s) => s.locationId).join()
  const suggested = ok && res.data.route_sequence_error === 'yes' && validPermutation(res.data.suggested_order, route.stops.length) ? res.data.suggested_order : null
  const newPos = new Map<number, number>()
  suggested?.forEach((orig, pos) => newPos.set(orig, pos))
  const showSuggested = suggested && view !== 'official'

  return (
    <>
      {route.stops.map((s, i) => {
        const np = newPos.get(i)
        const moved = showSuggested && np !== undefined && np !== i
        const shown = showSuggested && view === 'suggested' ? np ?? i : i
        return (
          <MapMarker key={`${route.id}-${i}`} lat={s.lat} lon={s.lon} zIndex={moved ? 4 : 2}>
            <span
              title={`${s.name}${moved ? ` · official ${i}, suggested ${np}` : ''}`}
              className={clsx(
                'flex h-[22px] min-w-[22px] items-center justify-center gap-1 border px-1 font-mono text-[11px] font-medium transition-colors',
                moved ? 'border-warn bg-paper text-warn outline outline-1 outline-offset-1 outline-warn'
                  : i === 0 || i === route.stops.length - 1 ? 'border-ink bg-ink text-paper' : 'border-ink bg-paper text-ink',
              )}
            >
              {shown}
              {moved && view === 'both' && <span className="text-[10px]" aria-hidden>→{np}</span>}
            </span>
          </MapMarker>
        )
      })}
    </>
  )
}
