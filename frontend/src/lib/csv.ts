import Papa from 'papaparse'
import { farOutliers, haversine, isValidCoord } from './geo'

/**
 * CSV layout expected by POST /fix-stops (see docs/apis/route-correction-apis.md):
 *  - named columns: route_id, location_id, latitude, longitude
 *  - positional (1-based): 3 sequence key, 4 location id, 5 stop name, 6 latitude, 7 longitude
 */
export const POS = { seq: 2, locationId: 3, name: 4, lat: 5, lon: 6 } as const
const REQUIRED_NAMED = ['route_id', 'location_id', 'latitude', 'longitude'] as const

export type Stop = {
  locationId: string
  name: string
  lat: number
  lon: number
  seq: string
  rowIndex: number
}

export type Route = {
  id: string
  index: number // zero-based position among distinct route_id values (the API's `count`)
  name: string
  stops: Stop[]
}

export type StopInfo = {
  locationId: string
  name: string
  lat: number
  lon: number
  rawLat: string
  rawLon: string
  routeIds: string[]
}

export type Dataset = {
  fileName: string
  text: string
  fields: string[]
  rows: string[][]
  col: { routeId: number; locationId: number; lat: number; lon: number; routeName: number }
  routes: Route[]
  stops: Map<string, StopInfo>
  warnings: string[]
}

export class CsvValidationError extends Error {
  constructor(message: string, public hint?: string) {
    super(message)
    this.name = 'CsvValidationError'
  }
}

function compareSeq(a: string, b: string): number {
  const na = Number(a), nb = Number(b)
  if (a.trim() !== '' && b.trim() !== '' && Number.isFinite(na) && Number.isFinite(nb)) return na - nb
  return a.localeCompare(b, undefined, { numeric: true })
}

export function parseRoutesCsv(text: string, fileName = 'routes.csv'): Dataset {
  const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: 'greedy' })
  const all = parsed.data
  if (all.length === 0) throw new CsvValidationError('The file is empty.', 'Choose a routes CSV export with a header row.')

  const fields = all[0].map((f) => f.trim())
  const lower = fields.map((f) => f.toLowerCase())
  const missing = REQUIRED_NAMED.filter((n) => !lower.includes(n))
  if (missing.length) {
    throw new CsvValidationError(
      `Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`,
      'The file needs route_id, location_id, latitude and longitude columns.',
    )
  }
  if (fields.length < 7) {
    throw new CsvValidationError(
      `Only ${fields.length} columns found; at least 7 are needed.`,
      'Stop data is read by position (columns 3–7), so keep the standard routes export layout.',
    )
  }

  const col = {
    routeId: lower.indexOf('route_id'),
    locationId: lower.indexOf('location_id'),
    lat: lower.indexOf('latitude'),
    lon: lower.indexOf('longitude'),
    routeName: lower.indexOf('route_name'),
  }

  const warnings: string[] = []
  if (col.locationId !== POS.locationId || col.lat !== POS.lat || col.lon !== POS.lon) {
    warnings.push(
      'Column order differs from the standard export (location_id, latitude, longitude should be columns 4, 6 and 7). The server reads stop data by position, so results may be wrong.',
    )
  }

  const rows = all.slice(1).map((r) => {
    const row = r.slice(0, fields.length)
    while (row.length < fields.length) row.push('')
    return row
  })
  if (rows.length === 0) throw new CsvValidationError('The file has a header but no stop rows.')

  const routeMap = new Map<string, Route>()
  const stops = new Map<string, StopInfo>()
  let badCoords = 0
  let inconsistent = 0

  rows.forEach((row, rowIndex) => {
    const routeId = row[col.routeId]?.trim()
    if (!routeId) return
    const lat = Number(row[POS.lat])
    const lon = Number(row[POS.lon])
    const locationId = row[POS.locationId]?.trim() ?? ''
    const name = row[POS.name]?.trim() || `Stop ${locationId}`

    let route = routeMap.get(routeId)
    if (!route) {
      route = {
        id: routeId,
        index: routeMap.size,
        name: col.routeName >= 0 ? row[col.routeName]?.trim() || `Route ${routeId}` : `Route ${routeId}`,
        stops: [],
      }
      routeMap.set(routeId, route)
    }
    if (!isValidCoord(lat, lon) || !locationId) {
      badCoords++
      return
    }
    route.stops.push({ locationId, name, lat, lon, seq: row[POS.seq] ?? '', rowIndex })

    const existing = stops.get(locationId)
    if (!existing) {
      stops.set(locationId, {
        locationId, name, lat, lon,
        rawLat: row[POS.lat], rawLon: row[POS.lon],
        routeIds: [routeId],
      })
    } else {
      if (!existing.routeIds.includes(routeId)) existing.routeIds.push(routeId)
      if (haversine(existing, { lat, lon }) > 1) inconsistent++
    }
  })

  const routes = [...routeMap.values()]
  routes.forEach((r) => r.stops.sort((a, b) => compareSeq(a.seq, b.seq)))
  if (routes.length === 0) throw new CsvValidationError('No rows have a route_id.')

  if (badCoords) warnings.push(`${badCoords} row${badCoords > 1 ? 's have' : ' has'} a missing location ID or invalid coordinates and will be skipped on the map.`)
  if (inconsistent) warnings.push(`${inconsistent} row${inconsistent > 1 ? 's give' : ' gives'} a different position for a stop that appears elsewhere in the file.`)

  const { far } = farOutliers([...stops.values()])
  if (far.length) {
    const list = far.slice(0, 4).map((s) => `${s.name} (ID ${s.locationId}, ${s.lat.toFixed(4)}, ${s.lon.toFixed(4)})`).join('; ')
    warnings.push(`${far.length} stop${far.length > 1 ? 's are' : ' is'} far from the rest of the network and likely mistyped: ${list}${far.length > 4 ? '; …' : ''}. The map is framed on the other stops.`)
  }

  return { fileName, text, fields, rows, col, routes, stops, warnings }
}

export type Correction = {
  locationId: string
  name: string
  routeIds: string[]
  from: { lat: number; lon: number }
  to: { lat: number; lon: number }
  toRaw: { lat: string; lon: string }
  distance: number
}

/** Stops whose coordinates differ between the original upload and the server's corrected CSV. */
export function diffDatasets(original: Dataset, corrected: Dataset): Correction[] {
  const out: Correction[] = []
  for (const [id, before] of original.stops) {
    const after = corrected.stops.get(id)
    if (!after) continue
    if (Math.abs(after.lat - before.lat) < 1e-7 && Math.abs(after.lon - before.lon) < 1e-7) continue
    out.push({
      locationId: id,
      name: before.name,
      routeIds: before.routeIds,
      from: { lat: before.lat, lon: before.lon },
      to: { lat: after.lat, lon: after.lon },
      toRaw: { lat: after.rawLat, lon: after.rawLon },
      distance: haversine(before, after),
    })
  }
  return out.sort((a, b) => b.distance - a.distance)
}

/** Original rows with only the accepted corrections applied; every other cell is untouched. */
export function buildCorrectedCsv(original: Dataset, accepted: Correction[]): string {
  const byId = new Map(accepted.map((c) => [c.locationId, c]))
  const latCols = new Set([original.col.lat, POS.lat])
  const lonCols = new Set([original.col.lon, POS.lon])
  const data = original.rows.map((row) => {
    const c = byId.get(row[POS.locationId]?.trim())
    if (!c) return row
    return row.map((cell, i) => (latCols.has(i) ? c.toRaw.lat : lonCols.has(i) ? c.toRaw.lon : cell))
  })
  return Papa.unparse({ fields: original.fields, data }, { newline: '\r\n' })
}

/** Stops object for POST /route-order: {"0": [lat, lon, name, location_id], ...} */
export function toRouteOrderStops(route: Route): Record<string, [number, number, string, number | string]> {
  const out: Record<string, [number, number, string, number | string]> = {}
  route.stops.forEach((s, i) => {
    const n = Number(s.locationId)
    out[String(i)] = [s.lat, s.lon, s.name, Number.isInteger(n) ? n : s.locationId]
  })
  return out
}

export function downloadText(text: string, fileName: string, type = 'text/csv;charset=utf-8') {
  downloadBlob(new Blob([text], { type }), fileName)
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** CSV text containing only the given routes' rows (header and column order kept). */
export function subsetCsv(ds: Dataset, routeIds: Set<string>): string {
  const data = ds.rows.filter((row) => routeIds.has(row[ds.col.routeId]?.trim()))
  return Papa.unparse({ fields: ds.fields, data }, { newline: '\r\n' })
}
