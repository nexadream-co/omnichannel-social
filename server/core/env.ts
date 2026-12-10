import { z } from 'zod'

const bool = z.enum(['true', 'false', '1', '0', '']).optional().transform(v => v === 'true' || v === '1')
const int = (fallback: number) => z.coerce.number().int().nonnegative().default(fallback)

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  NUXT_PUBLIC_APP_ENV: z.string().default('development'),
  NUXT_PUBLIC_SITE_URL: z.url().default('http://localhost:3000'),
  NUXT_PUBLIC_SHORT_URL: z.url().default('http://localhost:3000'),
  NUXT_PUBLIC_MEDIA_URL: z.string().default(''),

  DATABASE_URL: z.string().min(1),
  DB_DRIVER: z.enum(['pg', 'neon-ws']).default('pg'),
  DB_POOL_MAX: int(3),

  BETTER_AUTH_SECRET: z.string().default(''),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  FACEBOOK_LOGIN_APP_ID: z.string().default(''),
  FACEBOOK_LOGIN_APP_SECRET: z.string().default(''),
  /** Cloudflare Turnstile site key (public); read from NUXT_PUBLIC_TURNSTILE_SITE_KEY when this is empty. */
  TURNSTILE_SITE_KEY: z.string().default(''),
  /** Cloudflare Turnstile secret; empty turns the human check off (the site key is NUXT_PUBLIC_TURNSTILE_SITE_KEY). */
  TURNSTILE_SECRET_KEY: z.string().default(''),
  SETTINGS_SECRET: z.string().default(''),

  CRON_SECRET: z.string().default(''),
  INTERNAL_SIGNING_SECRET: z.string().default(''),
  JOBS_TIME_BUDGET_MS: int(45_000),
  JOBS_FANOUT_MAX: int(4),

  MEDIA_PROCESSOR_DRIVER: z.enum(['http', 'fake']).default('http'),
  MEDIA_PROCESSOR_URL: z.string().default(''),
  MEDIA_PROCESSOR_SECRET: z.string().default(''),

  R2_ACCOUNT_ID: z.string().default(''),
  R2_ACCESS_KEY_ID: z.string().default(''),
  R2_SECRET_ACCESS_KEY: z.string().default(''),
  R2_BUCKET: z.string().default(''),
  R2_ENDPOINT: z.string().default(''),
  BLOB_STORE_ID: z.string().default(''),
  BLOB_READ_WRITE_TOKEN: z.string().default(''),
  /** Empty: Vercel Blob when BLOB_READ_WRITE_TOKEN is set, otherwise R2. */
  STORAGE_DRIVER: z.enum(['r2', 'vercel-blob', 'fake', '']).default(''),

  META_APP_ID: z.string().default(''),
  META_APP_SECRET: z.string().default(''),
  META_GRAPH_VERSION: z.string().default('v25.0'),
  INSTAGRAM_APP_ID: z.string().default(''),
  INSTAGRAM_APP_SECRET: z.string().default(''),
  THREADS_APP_ID: z.string().default(''),
  THREADS_APP_SECRET: z.string().default(''),
  META_WEBHOOK_VERIFY_TOKEN: z.string().default(''),
  TIKTOK_CLIENT_KEY: z.string().default(''),
  TIKTOK_CLIENT_SECRET: z.string().default(''),
  X_CLIENT_ID: z.string().default(''),
  X_CLIENT_SECRET: z.string().default(''),
  /** A Google OAuth client of its own: the YouTube scopes need Google's verification, sign-in with Google doesn't. */
  YOUTUBE_CLIENT_ID: z.string().default(''),
  YOUTUBE_CLIENT_SECRET: z.string().default(''),
  LINKEDIN_CLIENT_ID: z.string().default(''),
  LINKEDIN_CLIENT_SECRET: z.string().default(''),
  /** LinkedIn's versioned REST API (YYYYMM); each version is supported for about a year. */
  LINKEDIN_API_VERSION: z.string().regex(/^\d{6}$/).default('202610'),

  /** Fallback SMTP server when the back-office SMTP host is empty (docs/blueprint/11 §4). */
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.string().default('587'),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),

  /** Telegram alerts (feature hidden while the token is empty). Webhook: POST /api/webhooks/telegram with this secret. */
  TELEGRAM_BOT_TOKEN: z.string().default(''),
  TELEGRAM_BOT_USERNAME: z.string().default(''),
  TELEGRAM_WEBHOOK_SECRET: z.string().default(''),
  /** Caption ideas through Claude; empty uses the built-in caption patterns. */
  ANTHROPIC_API_KEY: z.string().default(''),
  CAPTION_MODEL: z.string().default('claude-opus-5-5'),

  MAILPIT_URL: z.string().default(''),
  ADAPTER_MODE: z.enum(['real', 'fake']).default('real'),
  DEBUG_JOBS: bool
})

export type Env = Omit<z.infer<typeof schema>, 'STORAGE_DRIVER'> & {
  STORAGE_DRIVER: 'r2' | 'vercel-blob' | 'fake'
  isProduction: boolean
  siteUrl: string
  siteOrigin: string
  shortUrl: string
}

const REQUIRED_IN_PRODUCTION = ['BETTER_AUTH_SECRET', 'SETTINGS_SECRET', 'CRON_SECRET', 'INTERNAL_SIGNING_SECRET'] as const

let cached: Env | undefined
let overlay: Partial<Record<keyof Env, string>> = {}
let merged: Env | undefined

/**
 * Parses process.env once per function instance (docs/blueprint/19 §2 rule 8).
 * Throws with a readable message when a required value is missing.
 */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(source)
  if (!parsed.success) {
    const fields = parsed.error.issues.map(i => i.path.join('.')).join(', ')
    throw new Error(`Invalid environment: ${fields}`)
  }
  const value = parsed.data
  const isProduction = value.NUXT_PUBLIC_APP_ENV === 'production'
  if (isProduction) {
    const missing = REQUIRED_IN_PRODUCTION.filter(key => !value[key])
    if (missing.length) throw new Error(`Missing required environment in production: ${missing.join(', ')}`)
    if (value.BETTER_AUTH_SECRET.length < 32) throw new Error('BETTER_AUTH_SECRET must be at least 32 characters in production')
  }
  const siteUrl = value.NUXT_PUBLIC_SITE_URL.replace(/\/+$/, '')
  return {
    ...value,
    TURNSTILE_SITE_KEY: value.TURNSTILE_SITE_KEY || source.NUXT_PUBLIC_TURNSTILE_SITE_KEY || '',
    STORAGE_DRIVER: value.STORAGE_DRIVER || (value.BLOB_READ_WRITE_TOKEN ? 'vercel-blob' : 'r2'),
    isProduction,
    siteUrl,
    siteOrigin: new URL(siteUrl).origin,
    shortUrl: value.NUXT_PUBLIC_SHORT_URL.replace(/\/+$/, '')
  }
}

/**
 * The parsed env with the provider keys saved in the back office laid over it (server/core/credentials.ts keeps the
 * overlay fresh). Only credential fields are ever overlaid; everything else comes from process.env alone.
 */
export function env(): Env {
  cached ??= loadEnv()
  merged ??= { ...cached, ...overlay } as Env
  return merged
}

/** Replaces the credential overlay (non-empty values only). Returns true when something changed. */
export function setEnvOverlay(next: Partial<Record<keyof Env, string>>): boolean {
  const before = JSON.stringify(overlay)
  const after = JSON.stringify(next)
  if (before === after) return false
  overlay = { ...next }
  merged = undefined
  return true
}

/** The env value without the overlay (the admin page says where a key comes from). */
export function rawEnv(): Env {
  cached ??= loadEnv()
  return cached
}

/** Tests only. */
export function resetEnvCache() {
  cached = undefined
  merged = undefined
  overlay = {}
}
