import { CREDENTIAL_FIELDS } from '../../shared/utils/credentials'
import type { Executor } from './db/client'
import { rawEnv, setEnvOverlay, type Env } from './env'
import { resetCreatorAuth } from './services/auth/creator'
import { getAllSettings } from './settings'

/**
 * Lays the provider keys saved in the back office (admin → Integrasi) over env(), so adapters, sign-in and Turnstile
 * read one place. Called at the start of every server request (server/middleware/02.credentials.ts); the settings
 * cache makes that at most one query a minute per instance. A saved value wins; an empty one keeps the env variable.
 */
export async function refreshCredentials(db?: Executor): Promise<void> {
  const settings = await getAllSettings(db)
  const next: Partial<Record<keyof Env, string>> = {}
  for (const field of CREDENTIAL_FIELDS) {
    const value = settings[field.key]?.trim()
    if (value) next[field.env as keyof Env] = value
  }
  // Sign-in providers are fixed when the auth instance is built: build it again with the new keys.
  if (setEnvOverlay(next)) resetCreatorAuth()
}

export type CredentialSource = 'database' | 'env' | 'none'

/** Where each field's value comes from now, for the admin page. Values themselves are never returned. */
export async function credentialSources(db?: Executor): Promise<Record<string, CredentialSource>> {
  const settings = await getAllSettings(db)
  const fromEnv = rawEnv() as unknown as Record<string, string>
  return Object.fromEntries(CREDENTIAL_FIELDS.map(field => [
    field.key,
    settings[field.key]?.trim() ? 'database' : fromEnv[field.env] ? 'env' : 'none'
  ]))
}

/** Public values only: which sign-in buttons to draw and the Turnstile site key. */
export function publicAuthOptions(config: Env) {
  return {
    providers: [
      ...(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET ? ['google' as const] : []),
      ...(config.FACEBOOK_LOGIN_APP_ID && config.FACEBOOK_LOGIN_APP_SECRET ? ['facebook' as const] : [])
    ],
    turnstileSiteKey: config.TURNSTILE_SECRET_KEY && config.ADAPTER_MODE !== 'fake' ? config.TURNSTILE_SITE_KEY : ''
  }
}
