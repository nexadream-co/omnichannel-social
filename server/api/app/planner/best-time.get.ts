import { bestPostingTime } from '../../../core/planner/best-time'

export default defineEventHandler(async event => bestPostingTime(await requireWorkspaceContext(event)))
