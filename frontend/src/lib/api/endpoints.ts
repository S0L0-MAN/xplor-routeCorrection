import type { AxiosInstance } from 'axios'
import { API_PREFIX } from './client'

export type FixStopsResponse = {
  response: string
  next_route_count: number
  job_id: string
  download_endpoint: string
}

export type RouteOrderResponse = {
  route_sequence_error: 'yes' | 'no'
  reasons: string
  suggested_order: number[]
}

export type RouteOrderStops = Record<string, [number, number, string, number | string]>

export async function fixStops(
  api: AxiosInstance,
  args: { file: Blob; fileName: string; count: number; apiKey: string },
  signal?: AbortSignal,
): Promise<FixStopsResponse> {
  const form = new FormData()
  form.append('file', args.file, args.fileName)
  form.append('count', String(args.count))
  form.append('api_key', args.apiKey)
  const { data } = await api.post<FixStopsResponse>('/fix-stops', form, { signal })
  return data
}

/** Accepts a job id or the download_endpoint path returned by /fix-stops. */
export async function downloadJob(api: AxiosInstance, jobIdOrPath: string, signal?: AbortSignal): Promise<Blob> {
  const path = jobIdOrPath.startsWith(API_PREFIX) ? jobIdOrPath.slice(API_PREFIX.length) : `/download/${jobIdOrPath}`
  const { data } = await api.get<Blob>(path, { responseType: 'blob', signal })
  return data
}

export async function routeOrder(
  api: AxiosInstance,
  args: { routeId: number; stops: RouteOrderStops; apiKey: string },
  signal?: AbortSignal,
): Promise<RouteOrderResponse> {
  const { data } = await api.post<RouteOrderResponse>(
    '/route-order',
    { route_id: args.routeId, stops: args.stops, api_key: args.apiKey },
    { signal },
  )
  return data
}

/** Gemini rate-limit / quota errors (HTTP 429, RESOURCE_EXHAUSTED). */
export function isRateLimit(err: string | null): boolean {
  return !!err && /\b429\b|RESOURCE_EXHAUSTED|rate.?limit|quota/i.test(err)
}

/** Seconds Google asks us to wait ("Please retry in 17.56s" / "seconds: 17"), if stated. */
export function retryAfterSeconds(err: string | null): number | null {
  const m = err?.match(/retry in\s*([\d.]+)\s*s/i) ?? err?.match(/seconds:\s*(\d+)/i)
  return m ? Math.ceil(Number(m[1])) : null
}

/** One readable line instead of the raw server/Gemini error dump. */
export function summarizeServerError(err: string | null): string | null {
  if (!err) return null
  if (isRateLimit(err)) {
    const perMin = err.match(/quota_value:\s*(\d+)/i)?.[1] ?? err.match(/limit:\s*(\d+)/i)?.[1]
    const model = err.match(/model:\s*([\w-]+(?:\.[\w-]+)*)/i)?.[1]
    const details = [
      /free.?tier/i.test(err) ? 'free tier' : '',
      perMin ? `${perMin} requests/minute` : '',
    ].filter(Boolean).join(': ')
    const parts = [details, model ? `for ${model}` : ''].filter(Boolean).join(' ')
    return `Gemini rate limit reached${parts ? ` (${parts})` : ''}`
  }
  const first = err.split(/(?<=\.)\s|\n/)[0]
  return first.length > 220 ? first.slice(0, 217) + '…' : first
}

/** Parse the /fix-stops status message. */
export function parseFixResponse(r: FixStopsResponse): { done: boolean; continueFrom: number | null; error: string | null } {
  const done = /CSV UPDATED SUCCESSFULLY/i.test(r.response)
  const m = r.response.match(/continue with route count as\s*(\d+)/i)
  const err = r.response.match(/The error that occured is\s*([\s\S]*?)\s*$/i)?.[1]?.trim() ?? null
  return {
    done,
    continueFrom: m ? Number(m[1]) : done ? null : r.next_route_count + 1,
    error: err && err !== '[]' ? err.replace(/^\[|\]$/g, '').replace(/^['"]|['"]$/g, '') : null,
  }
}
