import { describe, expect, it } from 'vitest'
import { buildCorrectedCsv, diffDatasets, parseRoutesCsv, toRouteOrderStops } from '../csv'
import { buildSampleCsv, SAMPLE_MISPLACED_IDS, SAMPLE_REORDERED_ROUTES } from './sampleData'
import { checkOrder } from './engine'
import { runMockFixStops } from './server'

describe('sample data + mock engine', () => {
  const csv = buildSampleCsv()
  const ds = parseRoutesCsv(csv)

  it('parses the sample', () => {
    expect(ds.routes).toHaveLength(12)
    expect(ds.warnings).toEqual([])
  })

  it('fixes exactly the misplaced stops across chunked runs', () => {
    let text = csv
    let count = 0
    for (let guard = 0; guard < 10; guard++) {
      const r = runMockFixStops(text, count)
      text = r.csv
      if (r.done) break
      count = r.continueFrom
    }
    const fixed = parseRoutesCsv(text)
    const diff = diffDatasets(ds, fixed)
    expect(diff.map((d) => d.locationId).sort()).toEqual([...SAMPLE_MISPLACED_IDS].sort())
    for (const d of diff) expect(d.distance).toBeGreaterThan(2000)
  })

  it('flags order errors only on the reordered routes', () => {
    const flagged = ds.routes
      .filter((r) => checkOrder(r.stops.map((s) => ({ ...s, id: s.locationId }))).error)
      .map((r) => r.id)
    // misplaced stops can distort geometry, so check on the corrected network
    expect(flagged).toEqual(SAMPLE_REORDERED_ROUTES)
  })

  it('exports only accepted corrections and keeps other cells', () => {
    let text = csv, count = 0
    for (let g = 0; g < 10; g++) { const r = runMockFixStops(text, count); text = r.csv; if (r.done) break; count = r.continueFrom }
    const diff = diffDatasets(ds, parseRoutesCsv(text))
    const out = parseRoutesCsv(buildCorrectedCsv(ds, diff.slice(0, 1)))
    const changed = diffDatasets(ds, out)
    expect(changed.map((c) => c.locationId)).toEqual([diff[0].locationId])
    expect(out.rows.length).toBe(ds.rows.length)
  })

  it('builds route-order stops in API shape', () => {
    const s = toRouteOrderStops(ds.routes[0])
    expect(s['0']).toEqual([8.8392976, 76.6334046, 'THANNI', 1561])
  })
})
