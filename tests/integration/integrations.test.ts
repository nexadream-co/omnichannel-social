import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getIntegrations, updateIntegrations } from '../../server/core/admin/integrations'
import type { StaffContext } from '../../server/core/context'
import { publicAuthOptions, refreshCredentials } from '../../server/core/credentials'
import { closeDb, getDb } from '../../server/core/db/client'
import { appSettings } from '../../server/core/db/schema'
import { env, resetEnvCache } from '../../server/core/env'
import { xAdapter } from '../../server/core/channels/x'
import { invalidateSettingsCache } from '../../server/core/settings'
import { MASKED_SECRET } from '../../shared/utils/settings'
import { PERMISSION_KEYS } from '../../shared/utils/permissions'
import { testContext, truncate } from './helpers'

function staffCtx(permissions: string[] = [...PERMISSION_KEYS]): StaffContext {
  return { ...testContext(), staffUserId: 'staff-admin', staffName: 'Admin', permissions: new Set(permissions), isSuperAdmin: false, impersonatorId: null }
}

beforeEach(async () => {
  await truncate('app_settings', 'audit_logs')
  invalidateSettingsCache()
  resetEnvCache()
})
afterEach(() => {
  delete process.env.TIKTOK_CLIENT_KEY
  delete process.env.TIKTOK_CLIENT_SECRET
  resetEnvCache()
})
afterAll(closeDb)

describe('provider keys in the database', () => {
  it('a saved key wins over the env, an empty one falls back to it', async () => {
    process.env.TIKTOK_CLIENT_KEY = 'from-env'
    process.env.TIKTOK_CLIENT_SECRET = 'env-secret'
    resetEnvCache()
    expect(env().TIKTOK_CLIENT_KEY).toBe('from-env')

    await updateIntegrations(staffCtx(), { values: { 'credentials.tiktok.clientKey': 'from-db' } })
    expect(env().TIKTOK_CLIENT_KEY).toBe('from-db')
    expect(env().TIKTOK_CLIENT_SECRET).toBe('env-secret')

    await updateIntegrations(staffCtx(), { values: { 'credentials.tiktok.clientKey': '' } })
    expect(env().TIKTOK_CLIENT_KEY).toBe('from-env')
  })

  it('turns a platform on without a redeploy and stores secrets encrypted, never returned', async () => {
    expect(xAdapter.isConfigured()).toBe(false)
    await updateIntegrations(staffCtx(), { values: { 'credentials.x.clientId': 'cid', 'credentials.x.clientSecret': 'shh' } })
    expect(xAdapter.isConfigured()).toBe(true)

    const rows = await getDb().select().from(appSettings)
    expect(rows.find(r => r.key === 'credentials.x.clientSecret')!.value).not.toContain('shh')
    const { providers } = await getIntegrations(staffCtx())
    const x = providers.find(p => p.id === 'x')!
    expect(x.configured).toBe(true)
    expect(x.fields.find(f => f.key === 'credentials.x.clientSecret')).toMatchObject({ value: MASKED_SECRET, source: 'database' })
    expect(x.callbacks[0]).toMatch(/\/api\/app\/channels\/x\/callback$/)

    // Saving the mask back keeps the secret.
    await updateIntegrations(staffCtx(), { values: { 'credentials.x.clientSecret': MASKED_SECRET } })
    expect(env().X_CLIENT_SECRET).toBe('shh')
  })

  it('shows sign-in buttons only for complete pairs and the Turnstile key only with its secret', async () => {
    await updateIntegrations(staffCtx(), { values: { 'credentials.google.clientId': 'g', 'credentials.facebookLogin.appId': 'f', 'credentials.facebookLogin.appSecret': 'fs', 'credentials.turnstile.siteKey': 'site' } })
    const options = publicAuthOptions({ ...env(), ADAPTER_MODE: 'real' })
    expect(options.providers).toEqual(['facebook'])
    expect(options.turnstileSiteKey).toBe('')
    await updateIntegrations(staffCtx(), { values: { 'credentials.turnstile.secretKey': 'secret' } })
    expect(publicAuthOptions({ ...env(), ADAPTER_MODE: 'real' }).turnstileSiteKey).toBe('site')
  })

  it('ignores keys that are not credentials and needs settings.write', async () => {
    await updateIntegrations(staffCtx(), { values: { 'app.registrationOpen': 'false' } })
    expect((await getDb().select().from(appSettings)).some(r => r.key === 'app.registrationOpen')).toBe(false)
    await expect(updateIntegrations(staffCtx(['settings.read']), { values: {} })).rejects.toMatchObject({ statusCode: 403 })
    await refreshCredentials()
  })
})
