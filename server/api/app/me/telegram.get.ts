import { getTelegramStatus } from '../../../core/telegram'

export default defineEventHandler(async event => getTelegramStatus(await requireWorkspaceContext(event)))
