export type LatLon = { lat: number; lon: number }

const R = 6371008.8 // mean Earth radius, metres
const rad = (d: number) => (d * Math.PI) / 180

/** Great-circle distance in metres. */
export function haversine(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Initial bearing from a to b in degrees (0–360). */
export function bearing(a: LatLon, b: LatLon): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat))
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon))
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

export function pathLength(points: LatLon[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) total += haversine(points[i - 1], points[i])
  return total
}

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const s = [...values].sort((x, y) => x - y)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export type Bounds = [[number, number], [number, number]] // [[west, south], [east, north]]

export function boundsOf(points: LatLon[]): Bounds | null {
  if (points.length === 0) return null
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const p of points) {
    w = Math.min(w, p.lon); e = Math.max(e, p.lon)
    s = Math.min(s, p.lat); n = Math.max(n, p.lat)
  }
  return [[w, s], [e, n]]
}

export function isValidCoord(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
}

export function formatDistance(m: number): string {
  if (!Number.isFinite(m)) return '—'
  if (m < 1000) return `${Math.round(m)} m`
  return `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`
}

export function formatCoord(v: number): string {
  return Number.isFinite(v) ? v.toFixed(6) : '—'
}

/**
 * Points far outside the main body of the network (e.g. a stop typed with swapped or foreign
 * coordinates). "Far" = more than max(4 × the 90th-percentile distance from the median centre,
 * 100 km) away, so long intercity routes are not flagged.
 */
export function farOutliers<T extends LatLon>(points: T[]): { far: T[]; core: T[] } {
  if (points.length < 5) return { far: [], core: points }
  const centre = { lat: median(points.map((p) => p.lat)), lon: median(points.map((p) => p.lon)) }
  const d = points.map((p) => haversine(centre, p))
  const sorted = [...d].sort((a, b) => a - b)
  const p90 = sorted[Math.floor(sorted.length * 0.9)]
  const limit = Math.max(4 * p90, 100_000)
  const far: T[] = [], core: T[] = []
  points.forEach((p, i) => (d[i] > limit ? far : core).push(p))
  return { far, core }
}
