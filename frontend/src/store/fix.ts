import axios from 'axios'
import { create } from 'zustand'
import { buildCorrectedCsv, diffDatasets, parseRoutesCsv, subsetCsv, type Correction } from '../lib/csv'
import { downloadJob, fixStops, isRateLimit, parseFixResponse, retryAfterSeconds, summarizeServerError } from '../lib/api/endpoints'
import { toFriendlyError, type FriendlyError } from '../lib/api/errors'
import { effectiveCredentials, getApi, useSession } from './session'
import { useData } from './data'
import { useJobs } from './jobs'
import { useUi } from './ui'

export type Phase = 'setup' | 'running' | 'paused' | 'error' | 'review'
export type Decision = 'pending' | 'accepted' | 'rejected'
export type Compare = 'before' | 'after' | 'both'

export type RunLog = {
  at: number
  fromCount: number
  continueFrom: number | null
  done: boolean
  jobId: string
  serverError: string | null
}

type FixState = {
  phase: Phase
  startCount: number
  /** Route position the next call will start from. */
  cursor: number
  routesDone: number
  startedAt: number | null
  finishedAt: number | null
  logs: RunLog[]
  error: FriendlyError | null
  pauseReason: string | null
  /** Latest corrected CSV text (input for the next call). */
  workingText: string | null
  corrections: Correction[]
  decisions: Record<string, Decision>
  history: { id: string; prev: Decision }[]
  selectedId: string | null
  /** While waiting out a Gemini rate limit: when the next try starts, and why. */
  waitUntil: number | null
  waitReason: string | null
  autoContinue: boolean
  /** Routes uploaded per /fix-stops call. */
  batchSize: number
  /** Which network the map draws for changed routes. */
  compare: Compare
  setCompare: (c: Compare) => void
  setStartCount: (n: number) => void
  setAutoContinue: (b: boolean) => void
  setBatchSize: (n: number) => void
  start: () => Promise<void>
  resume: () => Promise<void>
  cancel: () => void
  reviewNow: () => void
  reset: () => void
  decide: (id: string, d: Decision) => void
  decideAll: (d: Decision, onlyPending?: boolean) => void
  undo: () => void
  select: (id: string | null) => void
}

let controller: AbortController | null = null
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms)
    signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Aborted', 'AbortError')) }, { once: true })
  })

const initial = {
  phase: 'setup' as Phase,
  cursor: 0,
  routesDone: 0,
  startedAt: null,
  finishedAt: null,
  logs: [] as RunLog[],
  error: null,
  pauseReason: null,
  workingText: null,
  corrections: [] as Correction[],
  decisions: {} as Record<string, Decision>,
  history: [] as { id: string; prev: Decision }[],
  selectedId: null,
  waitUntil: null as number | null,
  waitReason: null as string | null,
}

export const useFix = create<FixState>((set, get) => ({
  ...initial,
  startCount: 0,
  autoContinue: true,
  batchSize: 1,
  compare: 'both',
  setCompare: (compare) => set({ compare }),

  setStartCount: (startCount) => set({ startCount }),
  setAutoContinue: (autoContinue) => set({ autoContinue }),
  setBatchSize: (batchSize) => set({ batchSize: Math.max(1, Math.min(50, Math.round(batchSize))) }),

  start: async () => {
    const original = useData.getState().original
    if (!original) return
    useData.getState().setCorrected(null)
    const startCount = Math.min(get().startCount, original.routes.length - 1)
    set({ ...initial, phase: 'running', cursor: startCount, routesDone: startCount, startedAt: Date.now(), workingText: original.text })
    await loop()
  },

  resume: async () => {
    if (!get().workingText) return
    set({ phase: 'running', error: null, pauseReason: null, finishedAt: null })
    await loop()
  },

  cancel: () => {
    controller?.abort()
    controller = null
    const s = get()
    set({ phase: s.logs.length ? 'paused' : 'setup', pauseReason: s.logs.length ? 'Stopped by you.' : null, waitUntil: null, waitReason: null })
  },

  reviewNow: () => finishReview(),

  reset: () => {
    controller?.abort()
    controller = null
    useData.getState().setCorrected(null)
    set({ ...initial })
  },

  decide: (id, d) => {
    const prev = get().decisions[id] ?? 'pending'
    if (prev === d) return
    set((s) => ({ decisions: { ...s.decisions, [id]: d }, history: [...s.history, { id, prev }].slice(-200) }))
  },

  decideAll: (d, onlyPending = true) => {
    const s = get()
    const next = { ...s.decisions }
    for (const c of s.corrections) if (!onlyPending || next[c.locationId] === 'pending') next[c.locationId] = d
    set({ decisions: next, history: [] })
  },

  undo: () => {
    const h = get().history
    const last = h[h.length - 1]
    if (!last) return
    set((s) => ({ decisions: { ...s.decisions, [last.id]: last.prev }, history: h.slice(0, -1), selectedId: last.id }))
  },

  select: (selectedId) => set({ selectedId }),
}))

/**
 * Scans in batches: each call uploads only the next `batchSize` routes (with every correction
 * so far applied) using count=0, then merges the returned coordinates back into the whole network
 * by location_id, the same way the server applies a correction across its file. Short calls keep
 * reverse-proxy timeouts away and let the map show before/after as each batch lands.
 */
async function loop() {
  const original = useData.getState().original
  if (!original) return
  controller?.abort()
  const ctrl = new AbortController()
  controller = ctrl
  const signal = ctrl.signal
  const api = getApi()
  const total = original.routes.length
  const mock = useSession.getState().mock

  // A gateway in front of the server cuts requests off (504) after about a minute, roughly one
  // route's worth of Gemini + Places work. On a 504: halve the batch, else retry the route twice.
  let timeouts = 0
  let rateWaits = 0
  let batchOverride: number | null = null
  try {
    for (let guard = 0; guard < total * 3 + 10; guard++) {
      const s = useFix.getState()
      const from = s.cursor
      if (from >= total) return finishReview()
      const working = parseRoutesCsv(s.workingText!, original.fileName)
      const batch = original.routes.slice(from, from + (batchOverride ?? s.batchSize))
      const chunkText = subsetCsv(working, new Set(batch.map((r) => r.id)))
      const chunkIn = parseRoutesCsv(chunkText, original.fileName)
      const { apiKey } = effectiveCredentials()
      const file = new Blob([chunkText], { type: 'text/csv' })

      let res
      try {
        res = await fixStops(api, { file, fileName: original.fileName, count: 0, apiKey }, signal)
      } catch (e) {
        if (signal.aborted || !axios.isAxiosError(e) || e.response?.status !== 504) throw e
        const note = batch.length > 1
          ? `Gateway timeout on ${batch.length} routes; retrying with ${Math.max(1, Math.floor(batch.length / 2))}.`
          : `Gateway timeout on route ${from} (${batch[0].name}); retry ${timeouts + 1} of 2.`
        if (batch.length === 1 && ++timeouts > 2) throw e
        if (batch.length > 1) batchOverride = Math.max(1, Math.floor(batch.length / 2))
        useUi.getState().toast({ tone: 'warning', title: 'Server took too long', message: note })
        await sleep(3000, signal)
        continue
      }
      timeouts = 0
      const parsed = parseFixResponse(res)
      const out = await (await downloadJob(api, res.download_endpoint, signal)).text()
      if (signal.aborted) return

      // Routes of this batch the server finished.
      const processed = parsed.done ? batch.length : Math.max(0, Math.min(batch.length, parsed.continueFrom ?? 0))
      const moved = diffDatasets(chunkIn, parseRoutesCsv(out, original.fileName))
      const nextText = moved.length ? buildCorrectedCsv(working, moved) : s.workingText!
      const next = from + processed
      const done = next >= total

      useJobs.getState().add({
        jobId: res.job_id, downloadEndpoint: res.download_endpoint, fileName: original.fileName, createdAt: Date.now(),
        fromCount: from, continueFrom: done ? null : next, done, message: res.response, mock,
      })
      if (moved.length) useData.getState().setCorrected(parseRoutesCsv(nextText, original.fileName))
      const log: RunLog = { at: Date.now(), fromCount: from, continueFrom: done ? null : next, done, jobId: res.job_id, serverError: summarizeServerError(parsed.error) }
      useFix.setState((st) => ({ logs: [...st.logs, log], workingText: nextText, routesDone: next, cursor: next }))

      if (done) return finishReview()
      const why = summarizeServerError(parsed.error)
      if (processed === 0 && isRateLimit(parsed.error) && rateWaits < 6) {
        // Google says how long to wait; add a little slack. Free tier allows only a few calls a minute.
        rateWaits++
        const secs = Math.min(120, (retryAfterSeconds(parsed.error) ?? 30) + 3)
        useFix.setState({ waitUntil: Date.now() + secs * 1000, waitReason: why })
        await sleep(secs * 1000, signal)
        useFix.setState({ waitUntil: null, waitReason: null })
        continue
      }
      if (processed === 0) {
        useFix.setState({ phase: 'paused', pauseReason: `The server made no progress on route ${from} (${original.routes[from].name}).${why ? ` Reason: ${why}.` : ''}${isRateLimit(parsed.error) ? ' Waited and retried 6 times; continue later or use a Gemini key with a higher quota.' : ''}` })
        return
      }
      rateWaits = 0
      if (!useFix.getState().autoContinue && parsed.error) {
        useFix.setState({ phase: 'paused', pauseReason: `Stopped at route ${next} of ${total}. Reason: ${why}` })
        return
      }
      await sleep(mock ? 250 : isRateLimit(parsed.error) ? (retryAfterSeconds(parsed.error) ?? 20) * 1000 : parsed.error ? 5000 : 500, signal)
    }
    useFix.setState({ phase: 'paused', pauseReason: 'Stopped after too many calls without finishing.' })
  } catch (e) {
    if (signal.aborted) return
    const fe = toFriendlyError(e, 'fix-stops')
    useFix.setState({ phase: 'error', error: fe })
    useUi.getState().toast({ tone: 'error', title: fe.title, message: fe.message })
  } finally {
    if (controller === ctrl) controller = null
  }
}

function finishReview() {
  const { original, corrected } = useData.getState()
  if (!original) return
  const corrections = corrected ? diffDatasets(original, corrected) : []
  const decisions: Record<string, Decision> = {}
  for (const c of corrections) decisions[c.locationId] = 'pending'
  useFix.setState({
    phase: 'review', finishedAt: Date.now(), corrections, decisions, history: [],
    selectedId: corrections[0]?.locationId ?? null,
  })
  useUi.getState().toast({
    tone: 'success',
    title: corrections.length ? `${corrections.length} stops corrected` : 'No stops needed correcting',
    message: corrections.length ? 'Review each change on the map, then export.' : undefined,
  })
}
