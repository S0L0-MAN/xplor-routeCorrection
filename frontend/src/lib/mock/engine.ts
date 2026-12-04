/**
 * Stand-in for the server's Gemini + Google Places logic, used only in mock mode.
 * It is a geometric heuristic, not the real model, but returns responses in the real shapes.
 */
import { haversine, median, pathLength, type LatLon } from '../geo'

export type MockStop = LatLon & { id: string; name: string }

export type Flag = { index: number; reason: string; fix: LatLon }

/**
 * Find stops that look misplaced along one route and propose corrected positions.
 * Worst outlier first, re-evaluated after each fix, so one bad stop does not make
 * its neighbours look bad too.
 */
export function detectAnomalies(input: MockStop[]): Flag[] {
  const n = input.length
  if (n < 3) return []
  const stops = input.map((s) => ({ ...s }))
  const gaps = stops.slice(1).map((s, i) => haversine(stops[i], s))
  const med = Math.max(median(gaps), 300)
  const flags: Flag[] = []
  const done = new Set<number>()

  for (let guard = 0; guard < n; guard++) {
    let best: (Flag & { score: number }) | null = null
    for (let i = 0; i < n; i++) {
      if (done.has(i)) continue
      const s = stops[i]
      const prev = stops[i - 1]
      const next = stops[i + 1]
      let cand: (Flag & { score: number }) | null = null

      const dupe = stops.findIndex((o, j) => j < i && o.id !== s.id && haversine(o, s) < 5)
      if (dupe >= 0 && prev && next) {
        cand = { index: i, score: 1e9, reason: `Same coordinates as ${stops[dupe].name}`, fix: midpoint(prev, next, i) }
      } else if (prev && next) {
        const via = haversine(prev, s) + haversine(s, next)
        const direct = haversine(prev, next)
        const extra = via - direct
        if (via / Math.max(direct, 1) > 2.2 && extra > 6000) {
          cand = { index: i, score: extra, reason: `Detour of ${(extra / 1000).toFixed(1)} km between ${prev.name} and ${next.name}`, fix: midpoint(prev, next, i) }
        }
      } else {
        const nb = prev ?? next!
        const nb2 = prev ? stops[i - 2] : stops[i + 2]
        const d = haversine(s, nb)
        if (nb2 && d > Math.max(5 * med, 4000)) {
          // extrapolate one median gap beyond the neighbour, continuing the route's direction
          const k = med / (haversine(nb2, nb) || 1)
          cand = {
            index: i, score: d,
            reason: `End stop is ${(d / 1000).toFixed(1)} km from its neighbour`,
            fix: { lat: nb.lat + (nb.lat - nb2.lat) * k, lon: nb.lon + (nb.lon - nb2.lon) * k },
          }
        }
      }
      if (cand && (!best || cand.score > best.score)) best = cand
    }
    if (!best) break
    const { score: _score, ...flag } = best
    void _score
    flags.push(flag)
    done.add(flag.index)
    stops[flag.index] = { ...stops[flag.index], ...flag.fix }
  }
  return flags.sort((x, y) => x.index - y.index)
}

/** Midpoint of the neighbours, nudged slightly so it does not look synthetic. */
function midpoint(a: LatLon, b: LatLon, salt: number): LatLon {
  const jitter = (((salt * 9301 + 49297) % 233280) / 233280 - 0.5) * 0.0006
  return { lat: (a.lat + b.lat) / 2 + jitter, lon: (a.lon + b.lon) / 2 - jitter }
}

export type OrderVerdict = { error: boolean; suggested: number[]; reasons: string }

/**
 * Look for neighbouring stops that are visited in the wrong order: swapping them must
 * remove a clear back-and-forth (over 1 km and most of the gap between the two stops).
 */
export function checkOrder(stops: MockStop[]): OrderVerdict {
  const n = stops.length
  const order = stops.map((_, i) => i)
  if (n < 4) return { error: false, suggested: order, reasons: 'Too few stops to show a sequence problem; the official order is kept.' }

  const d = (a: number, b: number) => haversine(stops[order[a]], stops[order[b]])
  const swaps: [number, number, number][] = []
  for (let guard = 0; guard < n; guard++) {
    let best = -1, bestGain = 0
    for (let i = 1; i + 2 < n; i++) {
      const gain = d(i - 1, i) + d(i + 1, i + 2) - d(i - 1, i + 1) - d(i, i + 2)
      if (gain > Math.max(1000, 0.8 * d(i, i + 1)) && gain > bestGain) { best = i; bestGain = gain }
    }
    if (best < 0) break
    swaps.push([order[best], order[best + 1], bestGain])
    ;[order[best], order[best + 1]] = [order[best + 1], order[best]]
  }

  const first = stops[0], last = stops[n - 1]
  if (swaps.length === 0) {
    return {
      error: false,
      suggested: stops.map((_, i) => i),
      reasons: `The official sequence follows the GPS progression from ${first.name} to ${last.name} without backtracking. No reordering is justified.`,
    }
  }
  const parts = swaps.map(([a, b, gain]) =>
    `stops ${a} (${stops[a].name}) and ${b} (${stops[b].name}) are visited in the opposite order along the GPS progression; the official order doubles back about ${(gain / 2000).toFixed(1)} km between them`)
  const saved = (pathLength(stops) - pathLength(order.map((i) => stops[i]))) / 1000
  return {
    error: true,
    suggested: order,
    reasons:
      parts.map((p) => p[0].toUpperCase() + p.slice(1)).join('. ') +
      `. Swapping them gives a continuous path from ${first.name} to ${last.name} that is ${saved.toFixed(1)} km shorter. First and last stops are unchanged.`,
  }
}
