import { integrationsPatchSchema, updateIntegrations } from '../../../core/admin/integrations'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'settings.write')
  return updateIntegrations(ctx, await readValidatedJson(event, integrationsPatchSchema))
})
