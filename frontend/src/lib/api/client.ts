import axios, { type AxiosInstance } from 'axios'
import { mockAdapter } from '../mock/server'

export const API_PREFIX = '/api/route-correction'

/** Replaced with GEMINI_API_KEY by the Vite dev bridge; keep in sync with vite.config.ts. */
export const GEMINI_KEY_PLACEHOLDER = '__ENV_GEMINI_API_KEY__'

export type ClientConfig = {
  baseUrl: string // '' = same origin (or the Vite dev proxy)
  token: string
  mock: boolean
}

/** One axios instance per connection settings; the JWT goes in the `token` header. */
export function createApiClient(cfg: ClientConfig): AxiosInstance {
  const instance = axios.create({
    baseURL: cfg.baseUrl.replace(/\/+$/, '') + API_PREFIX,
    timeout: 0, // /fix-stops is long-running; requests are cancelled with AbortController instead
    adapter: cfg.mock ? mockAdapter : undefined,
  })
  instance.interceptors.request.use((config) => {
    if (cfg.token) config.headers.set('token', cfg.token)
    return config
  })
  return instance
}
