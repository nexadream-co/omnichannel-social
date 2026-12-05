import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetEnvCache } from '../../server/core/env'
import { requireCaptcha, verifyCaptcha } from '../../server/core/services/captcha'

const base = { DATABASE_URL: 'postgres://x', ADAPTER_MODE: 'real' }
function withEnv(values: Record<string, string>) {
  for (const [key, value] of Object.entries({ ...base, ...values })) vi.stubEnv(key, value)
  resetEnvCache()
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  resetEnvCache()
})

describe('human check (Turnstile)', () => {
  it('is off without a secret key', async () => {
    withEnv({ TURNSTILE_SECRET_KEY: '' })
    expect(await verifyCaptcha(undefined)).toBe(true)
  })

  it('needs an answer, and asks Cloudflare whether it is valid', async () => {
    withEnv({ TURNSTILE_SECRET_KEY: 'secret' })
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true })))
    vi.stubGlobal('fetch', fetchMock)
    expect(await verifyCaptcha('')).toBe(false)
    expect(await verifyCaptcha('answer', '203.0.113.7')).toBe(true)
    const body = (fetchMock.mock.calls[0] as unknown as [string, { body: URLSearchParams }])[1].body
    expect(body.get('response')).toBe('answer')
    expect(body.get('remoteip')).toBe('203.0.113.7')
  })

  it('rejects a failed answer or an unreachable check with a 400', async () => {
    withEnv({ TURNSTILE_SECRET_KEY: 'secret' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: false }))))
    await expect(requireCaptcha('answer')).rejects.toMatchObject({ statusCode: 400, data: { code: 'CAPTCHA_FAILED' } })
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    expect(await verifyCaptcha('answer')).toBe(false)
  })
})
