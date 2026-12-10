import { z } from 'zod'
import { CREDENTIAL_FIELDS, CREDENTIAL_PROVIDERS } from '../../../shared/utils/credentials'
import { MASKED_SECRET } from '../../../shared/utils/settings'
import { assertPermission, type StaffContext } from '../context'
import { credentialSources, refreshCredentials } from '../credentials'
import { env } from '../env'
import { getAllSettings } from '../settings'
import { updateAdminSettings } from './settings'

/**
 * GET /api/admin/integrations (admin → Integrasi): every provider with its fields, where each value comes from now
 * (saved here, the server env, or nowhere) and the callback addresses to register. Secrets come back as the mask
 * or '', never the value; env values are never returned at all.
 */
export async function getIntegrations(ctx: StaffContext) {
  assertPermission(ctx, 'settings.read')
  const [settings, sources] = await Promise.all([getAllSettings(ctx.db), credentialSources(ctx.db)])
  const site = env().siteUrl
  return {
    providers: CREDENTIAL_PROVIDERS.map(provider => ({
      ...provider,
      callbacks: provider.callbacks.map(path => `${site}${path}`),
      configured: provider.fields.every(field => sources[field.key] !== 'none'),
      fields: provider.fields.map(field => ({
        ...field,
        source: sources[field.key]!,
        value: field.secret ? (sources[field.key] === 'database' ? MASKED_SECRET : '') : (settings[field.key] ?? '')
      }))
    }))
  }
}

export const integrationsPatchSchema = z.object({ values: z.record(z.string(), z.string().max(2000)) })

/** PATCH /api/admin/integrations: saves through the settings store (encrypted, audited) and applies the keys at once. */
export async function updateIntegrations(ctx: StaffContext, input: z.infer<typeof integrationsPatchSchema>) {
  const allowed = new Set(CREDENTIAL_FIELDS.map(field => field.key))
  const values = Object.fromEntries(Object.entries(input.values).filter(([key]) => allowed.has(key)).map(([key, value]) => [key, value.trim()]))
  const result = await updateAdminSettings(ctx, { values })
  await refreshCredentials(ctx.db)
  return result
}
