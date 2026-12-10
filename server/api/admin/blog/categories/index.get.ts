import { listCategories } from '../../../../core/blog/service'

export default defineEventHandler(async event => listCategories(await requirePermission(event, 'blog.read')))
