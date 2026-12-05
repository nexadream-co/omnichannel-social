import { env } from '../../env'
import { appError } from '../../errors'

/**
 * Human check on forms that can send email or be abused by bots (sign-in, sign-up, password reset, resend
 * verification, contact). Cloudflare Turnstile vocabulary stays in this file. The browser sends the widget's answer in
 * the CAPTCHA_HEADER request header; when TURNSTILE_SECRET_KEY is empty (or ADAPTER_MODE=fake) the check is off, so
 * development, tests and an environment without keys keep working.
 */
export const CAPTCHA_HEADER = 'x-captcha-response'
const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const CAPTCHA_FAILED_MESSAGE = 'Pemeriksaan keamanan gagal. Muat ulang halaman lalu coba lagi.'

export function captchaEnabled(): boolean {
  const config = env()
  return Boolean(config.TURNSTILE_SECRET_KEY) && config.ADAPTER_MODE !== 'fake'
}

/** true when the answer is valid (or the check is off). Network trouble counts as a failure: the user can retry. */
export async function verifyCaptcha(token: string | null | undefined, ip?: string | null): Promise<boolean> {
  if (!captchaEnabled()) return true
  if (!token || token.length > 2048) return false
  const body = new URLSearchParams({ secret: env().TURNSTILE_SECRET_KEY, response: token })
  if (ip) body.set('remoteip', ip)
  try {
    const response = await fetch(VERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(8000) })
    if (!response.ok) return false
    const result = await response.json() as { success?: boolean }
    return result.success === true
  } catch {
    return false
  }
}

/** Throws a 400 with a Bahasa sentence when the answer is missing or wrong. */
export async function requireCaptcha(token: string | null | undefined, ip?: string | null): Promise<void> {
  if (!(await verifyCaptcha(token, ip))) throw appError(400, CAPTCHA_FAILED_MESSAGE, 'CAPTCHA_FAILED')
}
