import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AttributionControl, Map as MLMap, setWorkerUrl, type StyleSpecification } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useSession } from '../store/session'
import { installOverlay } from './layers'

// MapLibre v6 finds its worker relative to its own module, which Vite's pre-bundling moves.
setWorkerUrl(workerUrl)

const STYLE_URL = {
  dark: 'https://tiles.openfreemap.org/styles/dark',
  light: 'https://tiles.openfreemap.org/styles/positron',
} as const

const TINT = {
  dark: { background: '#17131c', water: '#221c2c' },
  light: { background: '#f2eaed', water: '#ddd4e2' },
} as const

type Ctx = { map: MLMap | null; styleVersion: number; offline: boolean }
const MapCtx = createContext<Ctx>({ map: null, styleVersion: 0, offline: false })
export const useMap = () => useContext(MapCtx)

export const KOLLAM: [number, number] = [76.6141, 8.8932]

async function loadStyle(theme: 'dark' | 'light'): Promise<{ style: StyleSpecification; offline: boolean }> {
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 6000)
    const res = await fetch(STYLE_URL[theme], { signal: ctrl.signal })
    clearTimeout(t)
    if (!res.ok) throw new Error(String(res.status))
    const style = (await res.json()) as StyleSpecification
    const tint = TINT[theme]
    for (const layer of style.layers) {
      if (layer.type === 'background') layer.paint = { ...layer.paint, 'background-color': tint.background }
      else if (layer.type === 'fill' && /water|ocean|sea/i.test(layer.id)) layer.paint = { ...layer.paint, 'fill-color': tint.water }
    }
    return { style, offline: false }
  } catch {
    // Offline or blocked tiles: the overlays still render on a plain background.
    return {
      offline: true,
      style: {
        version: 8,
        sources: {},
        layers: [{ id: 'background', type: 'background', paint: { 'background-color': TINT[theme].background } }],
      },
    }
  }
}

export function MapProvider({ children }: { children: ReactNode }) {
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MLMap | null>(null)
  const [styleVersion, setStyleVersion] = useState(0)
  const [offline, setOffline] = useState(false)
  const theme = useSession((s) => s.theme)

  useEffect(() => {
    if (!container.current) return
    const m = new MLMap({
      container: container.current,
      style: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': TINT[useSession.getState().theme].background } }] },
      center: KOLLAM,
      zoom: 11.2,
      pitch: 0,
      bearing: 0,
      attributionControl: false,
      // A survey sheet is flat and north-up.
      maxPitch: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    })
    m.touchZoomRotate.disableRotation()
    m.addControl(new AttributionControl({ compact: true, customAttribution: 'Map data © OpenStreetMap contributors · OpenFreeMap' }), 'bottom-right')
    // The basemap references a few sprite images it doesn't ship; register blanks to keep the console clean.
    m.on('styleimagemissing', (e) => {
      if (!m.hasImage(e.id)) m.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) })
    })
    m.on('style.load', () => {
      installOverlay(m)
      setStyleVersion((v) => v + 1)
    })
    // Start with the attribution collapsed to its (i) button so it doesn't run under the legend.
    m.once('load', () => m.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))
    setMap(m)
    ;(window as unknown as { __map?: MLMap }).__map = m
    return () => {
      m.remove()
      setMap(null)
    }
  }, [])

  useEffect(() => {
    if (!map) return
    let cancelled = false
    loadStyle(theme).then(({ style, offline }) => {
      if (cancelled) return
      setOffline(offline)
      map.setStyle(style, { diff: false })
    })
    return () => { cancelled = true }
  }, [map, theme])

  return (
    <MapCtx.Provider value={{ map, styleVersion, offline }}>
      {/* MapLibre's CSS makes its container position:relative, so the fixed sizing lives on a wrapper. */}
      <div className="fixed inset-0" role="region" aria-label="Route map">
        <div ref={container} className="h-full w-full" data-testid="map" />
      </div>
      {children}
    </MapCtx.Provider>
  )
}
