import { useEffect, useMemo, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Marker, type PositionAnchor } from 'maplibre-gl'
import { useMap } from './MapProvider'

/** Renders React content as a MapLibre marker anchored to a coordinate. */
export function MapMarker({
  lat, lon, anchor = 'center', offset, className, zIndex, children,
}: {
  lat: number
  lon: number
  anchor?: PositionAnchor
  offset?: [number, number]
  className?: string
  zIndex?: number
  children: ReactNode
}) {
  const { map } = useMap()
  const el = useMemo(() => document.createElement('div'), [])
  const marker = useMemo(() => new Marker({ element: el, anchor, offset }), [el, anchor, offset?.[0], offset?.[1]]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // MapLibre puts its own positioning classes on the element, so only add/remove ours.
    const classes = (className ?? '').split(/\s+/).filter(Boolean)
    el.classList.add(...classes)
    if (zIndex !== undefined) el.style.zIndex = String(zIndex)
    return () => { el.classList.remove(...classes) }
  }, [el, className, zIndex])

  // Keep presses/wheel on marker content from panning or zooming the map. 'click' is left
  // alone so React's handlers still fire; the map's own click handler ignores non-canvas targets.
  useEffect(() => {
    const stop = (e: Event) => e.stopPropagation()
    const events = ['mousedown', 'pointerdown', 'touchstart', 'dblclick', 'wheel'] as const
    events.forEach((t) => el.addEventListener(t, stop))
    return () => events.forEach((t) => el.removeEventListener(t, stop))
  }, [el])

  useEffect(() => {
    if (!map) return
    marker.setLngLat([lon, lat]).addTo(map)
    return () => { marker.remove() }
  }, [map, marker]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { marker.setLngLat([lon, lat]) }, [marker, lat, lon])

  return createPortal(children, el)
}
