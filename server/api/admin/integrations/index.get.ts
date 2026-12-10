import { getIntegrations } from '../../../core/admin/integrations'

export default defineEventHandler(async event => getIntegrations(await requirePermission(event, 'settings.read')))
