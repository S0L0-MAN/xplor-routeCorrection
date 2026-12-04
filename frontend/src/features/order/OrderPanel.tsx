import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import clsx from 'clsx'
import {
  AlertCircle, AlertTriangle, ArrowLeft, CircleCheck, Copy, Download, ListOrdered, LoaderCircle, Play, Radar, Search, Square,
} from 'lucide-react'
import { useData } from '../../store/data'
import { useOrder, type OrderResult } from '../../store/order'
import { isConnected, useSession } from '../../store/session'
import { useUi } from '../../store/ui'
import { SidePanel } from '../../components/SidePanel'
import { Badge, Button, Progress, Segmented, SectionTitle } from '../../components/ui'
import { downloadText, type Route } from '../../lib/csv'
import { validPermutation } from '../../map/MapScene'

export function OrderPanel() {
  const original = useData((s) => s.original)
  const corrected = useData((s) => s.corrected)
  const selectedRouteId = useData((s) => s.selectedRouteId)
  const ds = corrected ?? original
  const route = ds?.routes.find((r) => r.id === selectedRouteId)
  if (!ds) return null
  return route ? <RouteDetail route={route} /> : <RouteList routes={ds.routes} usingCorrected={!!corrected} />
}

function statusOf(r: OrderResult | undefined) {
  if (!r) return { tone: 'neutral' as const, label: 'Not checked' }
  if (r.status === 'loading') return { tone: 'brand' as const, label: 'Checking…' }
  if (r.status === 'error') return { tone: 'bad' as const, label: 'Error' }
  return r.data.route_sequence_error === 'yes' ? { tone: 'warn' as const, label: 'Out of order' } : { tone: 'ok' as const, label: 'In order' }
}

function RouteList({ routes, usingCorrected }: { routes: Route[]; usingCorrected: boolean }) {
  const [q, setQ] = useState('')
  const selectRoute = useData((s) => s.selectRoute)
  const { results, batch, checkAll, stopBatch } = useOrder()
  const session = useSession()
  const connected = isConnected(session)

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return routes
    return routes.filter((r) => r.id.includes(s) || r.name.toLowerCase().includes(s) || r.stops.some((x) => x.name.toLowerCase().includes(s)))
  }, [q, routes])

  const summary = useMemo(() => {
    let ok = 0, bad = 0, err = 0
    for (const r of routes) {
      const x = results[r.id]
      if (x?.status === 'done') x.data.route_sequence_error === 'yes' ? bad++ : ok++
      else if (x?.status === 'error') err++
    }
    return { ok, bad, err, checked: ok + bad + err }
  }, [routes, results])

  return (
    <SidePanel
      panelKey="order-list"
      label="Stop order"
      eyebrow="Recommendation only · nothing is changed"
      title="Validate stop order"
      icon={<ListOrdered className="size-5" />}
      footer={
        batch?.running ? (
          <div className="space-y-3">
            <div className="flex justify-between text-xs text-ink-2 tabular"><span>Checking route {Math.min(batch.done + 1, batch.total)} of {batch.total}</span><span>{Math.round((batch.done / batch.total) * 100)}%</span></div>
            <Progress value={(batch.done / batch.total) * 100} indeterminate label="Network check progress" />
            <Button variant="danger" className="w-full" icon={<Square className="size-3.5" />} onClick={stopBatch}>Stop checking</Button>
          </div>
        ) : (
          <Button
            variant="primary" size="lg" className="w-full" icon={<Radar className="size-4" />}
            onClick={connected ? checkAll : () => session.set({ connectOpen: true })}
            data-testid="check-all"
          >
            {connected ? `Check all ${routes.length} routes` : 'Connect to start'}
          </Button>
        )
      }
    >
      <p className="text-[13px] leading-relaxed text-ink-2">
        Each route's official stop order is compared with GPS trails from its most recent completed trips. Pick a route, or check the whole network.
      </p>
      {usingCorrected && <p className="mt-2 text-xs text-mark">Using corrected coordinates from your latest Fix Stops run.</p>}

      {summary.checked > 0 && (
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <SummaryTile tone="ok" value={summary.ok} label="In order" />
          <SummaryTile tone="warn" value={summary.bad} label="Out of order" />
          <SummaryTile tone="bad" value={summary.err} label="Errors" />
        </div>
      )}

      <div className="mt-4 flex items-center gap-2 rounded-[2px] border border-rule-strong bg-paper px-3 focus-within:border-ink">
        <Search className="size-4 text-ink-3" aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search routes or stops"
          aria-label="Search routes or stops"
          className="h-10 w-full bg-transparent text-sm text-ink placeholder:text-ink-3 outline-none focus-visible:outline-none"
        />
      </div>

      <div className="mt-4">
        <SectionTitle aside={<span className="text-[11px] text-ink-3 tabular">{filtered.length}</span>}>Routes</SectionTitle>
      </div>
      <ul className="space-y-1.5">
        {filtered.map((r) => {
          const st = statusOf(results[r.id])
          return (
            <li key={r.id}>
              <button
                onClick={() => selectRoute(r.id)}
                className="flex w-full items-center gap-3 border-b border-rule px-1 py-2.5 text-left transition-colors hover:bg-mark-soft"
                data-testid={`route-${r.id}`}
              >
                <span className="w-10 shrink-0 font-mono text-[11px] text-ink-3">{r.id}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink">{r.name}</span>
                  <span className="block text-[11px] text-ink-3">{r.stops.length} stops</span>
                </span>
                <Badge tone={st.tone} icon={results[r.id]?.status === 'loading' ? <LoaderCircle className="size-3 animate-spin" /> : undefined}>{st.label}</Badge>
              </button>
            </li>
          )
        })}
        {filtered.length === 0 && <li className="py-6 text-center text-xs text-ink-3">No routes match "{q}".</li>}
      </ul>
    </SidePanel>
  )
}

function SummaryTile({ tone, value, label }: { tone: 'ok' | 'warn' | 'bad'; value: number; label: string }) {
  return (
    <div className="border-y border-rule py-2">
      <div className={clsx('cond text-[22px] font-semibold leading-none tabular', tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : 'text-bad')}>{value}</div>
      <div className="text-[11px] text-ink-3">{label}</div>
    </div>
  )
}

function RouteDetail({ route }: { route: Route }) {
  const selectRoute = useData((s) => s.selectRoute)
  const { results, check, view, setView, batch } = useOrder()
  const session = useSession()
  const connected = isConnected(session)
  const res = results[route.id]
  const stale = res?.status === 'done' && res.stopIds.join() !== route.stops.map((s) => s.locationId).join()
  const done = res?.status === 'done' && !stale ? res : null
  const suggested = done && validPermutation(done.data.suggested_order, route.stops.length) ? done.data.suggested_order : null
  const problem = done?.data.route_sequence_error === 'yes'
  const loading = res?.status === 'loading'

  const copy = async () => {
    if (!suggested) return
    const text = JSON.stringify(suggested)
    try {
      await navigator.clipboard.writeText(text)
      useUi.getState().toast({ tone: 'success', title: 'Suggested order copied', message: text })
    } catch {
      useUi.getState().toast({ tone: 'error', title: 'Could not copy to clipboard' })
    }
  }
  const exportJson = () => {
    if (!suggested) return
    downloadText(
      JSON.stringify({
        route_id: Number(route.id),
        route_sequence_error: done!.data.route_sequence_error,
        reasons: done!.data.reasons,
        suggested_order: suggested,
        suggested_stops: suggested.map((i, pos) => ({ position: pos, original_index: i, location_id: route.stops[i].locationId, name: route.stops[i].name })),
      }, null, 2),
      `route_${route.id}_suggested_order.json`,
      'application/json',
    )
  }

  return (
    <SidePanel
      panelKey={`order-${route.id}`}
      label={`Route ${route.id} stop order`}
      eyebrow={`Route ${route.id} · ${route.stops.length} stops`}
      title={route.name}
      icon={<ListOrdered className="size-5" />}
      actions={
        <button onClick={() => selectRoute(null)} className="flex h-8 items-center gap-1 rounded-[2px] px-2 text-xs font-medium text-ink-2 hover:bg-mark-soft hover:text-ink" aria-label="Back to all routes">
          <ArrowLeft className="size-3.5" />All
        </button>
      }
      footer={
        <div className="space-y-2">
          <Button
            variant={done ? 'secondary' : 'primary'} size="lg" className="w-full" loading={loading}
            icon={<Play className="size-4" />}
            onClick={connected ? () => check(route) : () => session.set({ connectOpen: true })}
            disabled={batch?.running}
            data-testid="validate-route"
          >
            {loading ? 'Comparing with GPS trails…' : !connected ? 'Connect to start' : done ? 'Check again' : 'Validate stop order'}
          </Button>
          {suggested && problem && (
            <div className="grid grid-cols-2 gap-2">
              <Button size="sm" variant="secondary" icon={<Copy className="size-3.5" />} onClick={copy}>Copy order</Button>
              <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} onClick={exportJson}>Export JSON</Button>
            </div>
          )}
        </div>
      }
    >
      {stale && <p className="mb-3 border-l-2 border-warn py-1 pl-3 text-xs text-ink-2">The stops changed since the last check. Check again for an up-to-date verdict.</p>}

      {loading && (
        <div className="border border-rule-strong p-4" role="status">
          <p className="text-sm font-medium text-ink">Clustering GPS trails and asking Gemini…</p>
          <div className="mt-3"><Progress value={35} indeterminate label="Checking stop order" /></div>
        </div>
      )}

      {res?.status === 'error' && (
        <div className="border-l-2 border-bad py-1 pl-4" role="alert">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink"><AlertCircle className="size-4 text-bad" />{res.error.title}</p>
          <p className="mt-1 text-[13px] text-ink-2">{res.error.message}</p>
          {res.error.action === 'reconnect' && <Button size="sm" variant="secondary" className="mt-3" onClick={() => session.set({ connectOpen: true })}>Open connection settings</Button>}
        </div>
      )}

      {done && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
          className={clsx('border-l-2 py-1 pl-4', problem ? 'border-warn' : 'border-ok')}
          data-testid="order-verdict"
        >
          <p className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            {problem ? <AlertTriangle className="size-5 text-warn" /> : <CircleCheck className="size-5 text-ok" />}
            {problem ? 'Sequence problem found' : 'Order looks correct'}
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-2">{done.data.reasons}</p>
        </motion.div>
      )}

      {!res && (
        <div className="hatch border border-rule p-4 text-[13px] text-ink-2">
          The official order is drawn on the map with numbered stops. Validate it to compare against real GPS trails.
        </div>
      )}

      {suggested && problem && (
        <div className="mt-4">
          <Segmented
            label="Path shown on map"
            size="sm"
            value={view}
            onChange={setView}
            options={[{ value: 'official', label: 'Official' }, { value: 'suggested', label: 'Suggested' }, { value: 'both', label: 'Both' }]}
          />
        </div>
      )}

      <div className="mt-5">
        <SectionTitle>{suggested && problem ? 'Official vs suggested' : 'Official order'}</SectionTitle>
        <SequenceTable route={route} suggested={suggested && problem ? suggested : null} />
      </div>
    </SidePanel>
  )
}

function SequenceTable({ route, suggested }: { route: Route; suggested: number[] | null }) {
  return (
    <table className="w-full border-separate border-spacing-y-1 text-[12px]">
      <thead className="sr-only">
        <tr><th>Position</th><th>Official stop</th>{suggested && <th>Suggested stop</th>}</tr>
      </thead>
      <tbody>
        {route.stops.map((s, pos) => {
          const sug = suggested ? route.stops[suggested[pos]] : null
          const moved = suggested ? suggested[pos] !== pos : false
          return (
            <tr key={s.locationId + pos} className={clsx(moved && 'text-ink')}>
              <td className="w-7 pr-1 text-right font-mono text-[10px] text-ink-3 align-middle">{pos}</td>
              <td className={clsx('border-b border-rule px-2 py-1.5', moved && 'bg-mark-soft')}>
                <span className="block truncate text-ink-2">{s.name}</span>
              </td>
              {suggested && (
                <td className={clsx('border-b border-rule px-2 py-1.5', moved && 'font-semibold text-warn')}>
                  <span className="flex items-center gap-1.5 truncate">
                    {moved && <span className="border border-warn/70 px-1 font-mono text-[10px] font-normal text-warn">was {suggested[pos]}</span>}
                    <span className={clsx('truncate', moved ? 'text-ink' : 'text-ink-2')}>{sug!.name}</span>
                  </span>
                </td>
              )}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
