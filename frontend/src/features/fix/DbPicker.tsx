import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { Database, RefreshCw, Search } from 'lucide-react'
import { Button } from '../../components/ui'
import { useData } from '../../store/data'
import { describeDbError, fetchDistricts, fetchRoutes, fetchRouteStopsCsv, type District, type RouteSummary } from '../../lib/api/routeStops'
import { announceLoaded } from './Welcome'

const LAST_DISTRICT = 'rc-last-district'

type Load<T> = { status: 'idle' | 'loading' | 'ready' | 'error'; data: T; error?: string }

/** District → routes → load their stops from the internal server's database onto the map. */
export function DbPicker() {
  const [districts, setDistricts] = useState<Load<District[]>>({ status: 'loading', data: [] })
  const [districtId, setDistrictId] = useState<number | null>(() => Number(localStorage.getItem(LAST_DISTRICT)) || null)
  const [routes, setRoutes] = useState<Load<RouteSummary[]>>({ status: 'idle', data: [] })
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const ctl = new AbortController()
    setDistricts({ status: 'loading', data: [] })
    fetchDistricts(ctl.signal)
      .then((data) => setDistricts({ status: 'ready', data }))
      .catch((e) => { const m = describeDbError(e); if (m) setDistricts({ status: 'error', data: [], error: m }) })
    return () => ctl.abort()
  }, [retry])

  useEffect(() => {
    if (!districtId || districts.status !== 'ready') return
    if (!districts.data.some((d) => d.id === districtId)) { setDistrictId(null); return }
    localStorage.setItem(LAST_DISTRICT, String(districtId))
    const ctl = new AbortController()
    setRoutes({ status: 'loading', data: [] })
    setPicked(new Set())
    setQuery('')
    fetchRoutes(districtId, ctl.signal)
      .then((data) => setRoutes({ status: 'ready', data }))
      .catch((e) => { const m = describeDbError(e); if (m) setRoutes({ status: 'error', data: [], error: m }) })
    return () => ctl.abort()
  }, [districtId, districts])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return routes.data
    return routes.data.filter((r) => String(r.route_id).includes(q) || (r.route_name ?? '').toLowerCase().includes(q))
  }, [routes.data, query])

  const district = districts.data.find((d) => d.id === districtId)
  const toggle = (id: number) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const stopTotal = (picked.size ? routes.data.filter((r) => picked.has(r.route_id)) : routes.data).reduce((a, r) => a + r.stop_count, 0)

  const load = async () => {
    if (!districtId || !district) return
    setLoading(true)
    setLoadError('')
    try {
      const ids = picked.size && picked.size <= 500 ? [...picked].sort((a, b) => a - b) : []
      const csv = await fetchRouteStopsCsv(districtId, ids)
      const slug = district.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')
      const name = ids.length ? `${slug}_${ids.length}_routes.csv` : `${slug}_all_routes.csv`
      if (useData.getState().loadText(csv, name)) announceLoaded()
    } catch (e) {
      setLoadError(describeDbError(e))
    } finally {
      setLoading(false)
    }
  }

  if (districts.status === 'error') {
    return (
      <div className="border-l-2 border-bad py-1 pl-3" role="alert">
        <p className="text-sm text-ink">{districts.error}</p>
        <Button size="sm" variant="secondary" className="mt-2" icon={<RefreshCw className="size-3.5" />} onClick={() => setRetry((n) => n + 1)}>Retry</Button>
      </div>
    )
  }

  return (
    <div data-testid="db-picker">
      <label htmlFor="db-district" className="label mb-1.5 block">District</label>
      <select
        id="db-district"
        value={districtId ?? ''}
        onChange={(e) => setDistrictId(Number(e.target.value) || null)}
        disabled={districts.status !== 'ready'}
        className="h-9 w-full rounded-[2px] border border-rule-strong bg-paper px-2.5 font-mono text-[13px] text-ink outline-none focus:border-ink [&>option]:bg-paper"
      >
        <option value="">{districts.status === 'loading' ? 'Loading districts…' : 'Choose a district'}</option>
        {districts.data.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>

      {districtId && (
        <div className="mt-4">
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="label">Routes</span>
            {routes.status === 'ready' && (
              <span className="font-mono text-[11px] text-ink-3">
                {picked.size ? `${picked.size} of ${routes.data.length} picked` : `all ${routes.data.length}`}
                {picked.size > 0 && <button className="ml-2 underline hover:text-ink" onClick={() => setPicked(new Set())}>clear</button>}
              </span>
            )}
          </div>

          {routes.status === 'loading' && <p className="hatch border border-rule px-3 py-4 text-center text-xs text-ink-3">Loading routes…</p>}
          {routes.status === 'error' && <p className="border-l-2 border-bad py-1 pl-3 text-sm text-ink" role="alert">{routes.error}</p>}
          {routes.status === 'ready' && (
            routes.data.length === 0 ? (
              <p className="hatch border border-rule px-3 py-4 text-center text-xs text-ink-3">No active routes start in this district.</p>
            ) : (
              <>
                <div className="flex items-center gap-2 border border-rule-strong bg-paper px-2.5 focus-within:border-ink">
                  <Search className="size-3.5 shrink-0 text-ink-3" aria-hidden />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter by name or ID"
                    aria-label="Filter routes"
                    className="h-8 w-full bg-transparent font-mono text-[12.5px] text-ink placeholder:text-ink-3 outline-none"
                  />
                </div>
                <ul className="scroll-area mt-1 max-h-[220px] border border-rule" data-lenis-prevent aria-label="Routes in district">
                  {shown.map((r) => (
                    <li key={r.route_id}>
                      <label className={clsx('flex cursor-pointer items-center gap-2.5 border-b border-rule px-2.5 py-1.5 text-[13px] last:border-b-0 hover:bg-mark-soft', picked.has(r.route_id) && 'bg-mark-soft')}>
                        <input type="checkbox" checked={picked.has(r.route_id)} onChange={() => toggle(r.route_id)} className="accent-[var(--mark)]" />
                        <span className="w-10 shrink-0 font-mono text-[11px] text-ink-3">{r.route_id}</span>
                        <span className="min-w-0 flex-1 truncate text-ink">{r.route_name?.trim() || 'Unnamed route'}</span>
                        <span className="shrink-0 font-mono text-[11px] text-ink-3">{r.stop_count}</span>
                      </label>
                    </li>
                  ))}
                  {shown.length === 0 && <li className="px-2.5 py-3 text-center text-xs text-ink-3">No routes match “{query}”.</li>}
                </ul>
                <p className="mt-1.5 text-[11.5px] text-ink-3">Leave everything unticked to load the whole district.</p>
              </>
            )
          )}
        </div>
      )}

      {loadError && <p className="mt-3 border-l-2 border-bad py-1 pl-3 text-sm text-ink" role="alert">{loadError}</p>}

      <Button
        variant="primary"
        size="lg"
        className="mt-4 w-full"
        icon={<Database className="size-4" />}
        loading={loading}
        disabled={routes.status !== 'ready' || routes.data.length === 0}
        onClick={load}
        data-testid="db-load"
      >
        {routes.status !== 'ready' || !routes.data.length
          ? 'Load routes'
          : `Load ${picked.size || routes.data.length} route${(picked.size || routes.data.length) === 1 ? '' : 's'} · ${stopTotal} stops`}
      </Button>
    </div>
  )
}
