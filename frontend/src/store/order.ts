import { create } from 'zustand'
import { routeOrder, type RouteOrderResponse } from '../lib/api/endpoints'
import { toFriendlyError, type FriendlyError } from '../lib/api/errors'
import { toRouteOrderStops, type Route } from '../lib/csv'
import { effectiveCredentials, getApi } from './session'
import { currentDataset } from './data'
import { useUi } from './ui'

export type OrderResult =
  | { status: 'loading' }
  | { status: 'done'; data: RouteOrderResponse; at: number; stopIds: string[] }
  | { status: 'error'; error: FriendlyError }

export type PathView = 'official' | 'suggested' | 'both'

type OrderState = {
  results: Record<string, OrderResult>
  view: PathView
  batch: { running: boolean; done: number; total: number } | null
  setView: (v: PathView) => void
  check: (route: Route, opts?: { silent?: boolean; signal?: AbortSignal }) => Promise<void>
  checkAll: () => Promise<void>
  stopBatch: () => void
  clear: () => void
}

let batchCtrl: AbortController | null = null

export const useOrder = create<OrderState>((set, get) => ({
  results: {},
  view: 'both',
  batch: null,
  setView: (view) => set({ view }),

  check: async (route, opts = {}) => {
    const id = route.id
    const routeId = Number(id)
    if (!Number.isInteger(routeId)) {
      set((s) => ({ results: { ...s.results, [id]: { status: 'error', error: { title: 'Route ID must be a number', message: `"${id}" is not an integer route_id, which the API requires.` } } } }))
      return
    }
    set((s) => ({ results: { ...s.results, [id]: { status: 'loading' } } }))
    try {
      const data = await routeOrder(getApi(), { routeId, stops: toRouteOrderStops(route), apiKey: effectiveCredentials().apiKey }, opts.signal)
      set((s) => ({ results: { ...s.results, [id]: { status: 'done', data, at: Date.now(), stopIds: route.stops.map((x) => x.locationId) } } }))
      if (!opts.silent) {
        useUi.getState().toast(
          data.route_sequence_error === 'yes'
            ? { tone: 'warning', title: `Route ${id}: sequence problem found`, message: 'See the suggested order on the map.' }
            : { tone: 'success', title: `Route ${id}: order looks correct` },
        )
      }
    } catch (e) {
      if (opts.signal?.aborted) {
        set((s) => {
          const { [id]: _drop, ...rest } = s.results
          void _drop
          return { results: rest }
        })
        return
      }
      const error = toFriendlyError(e, 'route-order')
      set((s) => ({ results: { ...s.results, [id]: { status: 'error', error } } }))
      if (!opts.silent) useUi.getState().toast({ tone: 'error', title: error.title, message: error.message })
    }
  },

  checkAll: async () => {
    const ds = currentDataset()
    if (!ds || get().batch?.running) return
    batchCtrl = new AbortController()
    const signal = batchCtrl.signal
    const routes = ds.routes
    set({ batch: { running: true, done: 0, total: routes.length } })
    for (const r of routes) {
      if (signal.aborted) break
      await get().check(r, { silent: true, signal })
      set((s) => ({ batch: s.batch && { ...s.batch, done: s.batch.done + 1 } }))
    }
    const results = get().results
    const problems = routes.filter((r) => { const x = results[r.id]; return x?.status === 'done' && x.data.route_sequence_error === 'yes' }).length
    set((s) => ({ batch: s.batch && { ...s.batch, running: false } }))
    if (!signal.aborted) {
      useUi.getState().toast({ tone: problems ? 'warning' : 'success', title: 'Network check complete', message: problems ? `${problems} route${problems > 1 ? 's have' : ' has'} a sequence problem.` : 'Every route is in a consistent order.' })
    }
    batchCtrl = null
  },

  stopBatch: () => {
    batchCtrl?.abort()
    set((s) => ({ batch: s.batch && { ...s.batch, running: false } }))
  },

  clear: () => {
    batchCtrl?.abort()
    set({ results: {}, batch: null })
  },
}))
