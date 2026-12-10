import { listPublicCategories } from '../../../core/blog/public'

export default defineEventHandler(async event => ({ items: await listPublicCategories(requestContext(event).db) }))
