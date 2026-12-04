import { describe, expect, it } from 'vitest'
import { isRateLimit, parseFixResponse, retryAfterSeconds, summarizeServerError } from './endpoints'

// Shape of the real error the server relayed from Gemini (free tier, 5 requests/minute).
const GEMINI_429 = `429 You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://ai.dev/rate-limit. * Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 5, model: gemini-3.6-flash, description: Generate content requests per minute limit exceeded on Free Tier. Please retry in 17.568270677s. [links { description: "Learn more" }, quota_metric: "x" quota_id: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" quota_dimensions { key: "model" value: "gemini-3.6-flash" } quota_value: 5 }, retry_delay { seconds: 17 }]`

describe('server error helpers', () => {
  it('recognises and summarises a Gemini rate limit', () => {
    expect(isRateLimit(GEMINI_429)).toBe(true)
    expect(retryAfterSeconds(GEMINI_429)).toBe(18)
    expect(summarizeServerError(GEMINI_429)).toBe('Gemini rate limit reached (free tier: 5 requests/minute for gemini-3.6-flash)')
  })
  it('shortens other errors to their first sentence', () => {
    expect(isRateLimit('Places lookup failed. Details follow')).toBe(false)
    expect(summarizeServerError('Places lookup failed. Details follow')).toBe('Places lookup failed.')
    expect(summarizeServerError(null)).toBeNull()
  })
  it('parses the real /fix-stops messages', () => {
    const ok = parseFixResponse({ response: 'CSV UPDATED SUCCESSFULLY', next_route_count: 1, job_id: 'x', download_endpoint: '/d' })
    expect(ok).toMatchObject({ done: true })
    const part = parseFixResponse({ response: `csv updated till 0...continue with route count as 0\nThe error that occured is ['${GEMINI_429}']\n`, next_route_count: 0, job_id: 'x', download_endpoint: '/d' })
    expect(part.done).toBe(false)
    expect(part.continueFrom).toBe(0)
    expect(isRateLimit(part.error)).toBe(true)
  })
})

describe('model name at the end of a sentence', () => {
  it('drops the full stop', () => {
    expect(summarizeServerError('429 quota exceeded, limit: 5, model: gemini-3.6-flash. Please retry in 2s.')).toBe('Gemini rate limit reached (5 requests/minute for gemini-3.6-flash)')
  })
})
