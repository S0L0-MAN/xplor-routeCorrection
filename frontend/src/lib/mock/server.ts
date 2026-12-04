/**
 * In-browser mock of the Route Correction API. Plugged into axios as a custom adapter,
 * so the app's real API client code runs unchanged in mock mode.
 */
import Papa from 'papaparse'
import { AxiosError, AxiosHeaders, CanceledError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { parseRoutesCsv, POS } from '../csv'
import { checkOrder, detectAnomalies, type MockStop } from './engine'

export type MockScenario = 'normal' | 'expired-token' | 'gemini-rejected' | 'no-trips' | 'gateway-timeout' | 'rate-limited'

let fixCalls = 0

export const mockSettings = {
  scenario: 'normal' as MockScenario,
  /** Routes processed per /fix-stops call before the simulated rate limit stops the run. */
  routesPerCall: 5,
  /** Simulated Gemini latency per route, ms. */
  msPerRoute: 420,
}

const CHUNK_ERROR = "['429 Resource exhausted: Gemini rate limit reached (simulated)']"

export type MockFixResult = {
  csv: string
  done: boolean
  lastProcessed: number
  continueFrom: number
  response: string
  routesInRun: number
}

/** Pure processing step, shared by the adapter and unit tests. */
export function runMockFixStops(text: string, count: number): MockFixResult {
  const ds = parseRoutesCsv(text)
  if (!Number.isInteger(count) || count < 0 || count >= ds.routes.length) {
    throw Object.assign(new Error(`count ${count} is beyond the ${ds.routes.length} routes in the file`), { status: 400 })
  }
  const coords = new Map<string, { lat: number; lon: number }>()
  for (const [id, s] of ds.stops) coords.set(id, { lat: s.lat, lon: s.lon })
  const fixed = new Map<string, { lat: number; lon: number }>()

  const end = Math.min(ds.routes.length, count + mockSettings.routesPerCall)
  for (let r = count; r < end; r++) {
    const route = ds.routes[r]
    const stops: MockStop[] = route.stops.map((s) => ({ id: s.locationId, name: s.name, ...coords.get(s.locationId)! }))
    for (const f of detectAnomalies(stops)) {
      const id = stops[f.index].id
      coords.set(id, f.fix)
      fixed.set(id, f.fix)
    }
  }

  const rows = ds.rows.map((row) => {
    const f = fixed.get(row[POS.locationId]?.trim())
    if (!f) return row
    const out = [...row]
    out[ds.col.lat] = f.lat.toFixed(7)
    out[ds.col.lon] = f.lon.toFixed(7)
    return out
  })
  const csv = Papa.unparse({ fields: ds.fields, data: rows }, { newline: '\r\n' })
  const done = end >= ds.routes.length
  const last = end - 1
  return {
    csv,
    done,
    lastProcessed: last,
    continueFrom: last + 1,
    routesInRun: end - count,
    response: done
      ? 'CSV UPDATED SUCCESSFULLY'
      : `csv updated till ${last}...continue with route count as ${last + 1}\nThe error that occured is ${CHUNK_ERROR}\n`,
  }
}

const jobs = new Map<string, { csv: string; createdAt: number }>()

function newJobId(): string {
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
}

function wait(ms: number, signal?: AbortSignal | { aborted?: boolean }) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new CanceledError())
    const t = setTimeout(resolve, ms)
    if (signal && 'addEventListener' in signal) {
      ;(signal as AbortSignal).addEventListener('abort', () => { clearTimeout(t); reject(new CanceledError()) }, { once: true })
    }
  })
}

function respond(config: InternalAxiosRequestConfig, status: number, data: unknown, headers: Record<string, string> = {}): AxiosResponse {
  const response: AxiosResponse = {
    data, status, statusText: String(status),
    headers: new AxiosHeaders({ 'content-type': 'application/json', ...headers }),
    config, request: {},
  }
  if (status >= 400) {
    throw new AxiosError(
      `Request failed with status code ${status}`,
      status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
      config, {}, response,
    )
  }
  return response
}

const fail = (config: InternalAxiosRequestConfig, status: number, detail: string) => respond(config, status, { detail })

export const mockAdapter: AxiosAdapter = async (config) => {
  const url = config.url ?? ''
  const method = (config.method ?? 'get').toLowerCase()
  const token = config.headers?.get?.('token') ?? (config.headers as Record<string, unknown> | undefined)?.token
  await wait(250, config.signal)

  if (!token) return fail(config, 422, 'Missing token header')
  if (mockSettings.scenario === 'expired-token') return fail(config, 401, 'Token expired')

  if (method === 'post' && url.endsWith('/fix-stops')) {
    const form = config.data as FormData
    const file = form?.get?.('file')
    const countRaw = form?.get?.('count')
    const apiKey = String(form?.get?.('api_key') ?? '')
    if (!(file instanceof Blob)) return fail(config, 422, 'file: field required')
    const count = Number(countRaw)
    if (countRaw === null || !Number.isInteger(count)) return fail(config, 422, 'count: value is not a valid integer')
    if (!apiKey.trim() || apiKey.length > 512) return fail(config, 400, 'api_key is empty or too long')
    if (mockSettings.scenario === 'gemini-rejected') {
      await wait(800, config.signal)
      return fail(config, 502, 'Upstream processing failed (ClientError)')
    }
    if (mockSettings.scenario === 'gateway-timeout' && fixCalls++ % 2 === 0) {
      await wait(400, config.signal)
      return fail(config, 504, '504 Gateway Time-out (simulated)')
    }
    if (mockSettings.scenario === 'rate-limited' && fixCalls++ % 2 === 0) {
      // What the real server returns when Gemini's free tier quota is hit: 200, no progress, a 429 note.
      const jobId = newJobId()
      jobs.set(jobId, { csv: await file.text(), createdAt: Date.now() })
      return respond(config, 200, {
        response: "csv updated till 0...continue with route count as 0\nThe error that occured is ['429 You exceeded your current quota. * Quota exceeded for metric: generate_content_free_tier_requests, limit: 5, model: gemini-3.6-flash. Please retry in 0.5s. (simulated)']\n",
        next_route_count: 0,
        job_id: jobId,
        download_endpoint: `/api/route-correction/download/${jobId}`,
      })
    }
    let result: MockFixResult
    try {
      result = runMockFixStops(await file.text(), count)
    } catch (e) {
      const status = (e as { status?: number }).status ?? 400
      return fail(config, status, (e as Error).message)
    }
    await wait(result.routesInRun * mockSettings.msPerRoute, config.signal)
    const jobId = newJobId()
    jobs.set(jobId, { csv: result.csv, createdAt: Date.now() })
    return respond(config, 200, {
      response: result.response,
      next_route_count: result.lastProcessed,
      job_id: jobId,
      download_endpoint: `/api/route-correction/download/${jobId}`,
    })
  }

  const dl = url.match(/\/download\/([^/?#]+)$/)
  if (method === 'get' && dl) {
    const id = dl[1]
    if (!/^[0-9a-f]{32}$/.test(id)) return fail(config, 400, 'Invalid job_id')
    const job = jobs.get(id)
    if (!job || Date.now() - job.createdAt > 24 * 3600 * 1000) return fail(config, 404, 'File not found or expired')
    return respond(config, 200, new Blob([job.csv], { type: 'text/csv' }), {
      'content-type': 'text/csv',
      'content-disposition': 'attachment; filename="processed_file.csv"',
    })
  }

  if (method === 'post' && url.endsWith('/route-order')) {
    let body: { route_id?: unknown; stops?: unknown; api_key?: unknown }
    try {
      body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
    } catch {
      return fail(config, 400, 'Invalid request body')
    }
    const stopsObj = body?.stops as Record<string, [number, number, string, number]> | undefined
    if (!Number.isInteger(body?.route_id) || !stopsObj || typeof stopsObj !== 'object' || !Object.keys(stopsObj).length || typeof body.api_key !== 'string' || !body.api_key.trim()) {
      return fail(config, 400, 'Invalid request body')
    }
    if (mockSettings.scenario === 'gemini-rejected') return fail(config, 502, 'Upstream processing failed (ClientError)')
    if (mockSettings.scenario === 'no-trips') return fail(config, 404, 'No completed trips for this route')
    const entries = Object.keys(stopsObj).map(Number).sort((a, b) => a - b).map((k) => stopsObj[String(k)])
    if (entries.length < 3) return fail(config, 422, 'Not enough GPS trip data to validate the route')
    await wait(900 + entries.length * 60, config.signal)
    const verdict = checkOrder(entries.map(([lat, lon, name, id]) => ({ lat, lon, name, id: String(id) })))
    return respond(config, 200, {
      route_sequence_error: verdict.error ? 'yes' : 'no',
      reasons: verdict.reasons,
      suggested_order: verdict.suggested,
    })
  }

  return fail(config, 404, 'Not found')
}
