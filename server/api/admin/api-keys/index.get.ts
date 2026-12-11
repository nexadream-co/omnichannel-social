import { listApiKeys } from '../../../core/api-keys'

export default defineEventHandler(async event => listApiKeys(await requirePermission(event, 'api-keys.read')))
