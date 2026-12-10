import { listCategories } from '../../../../../core/blog/service'

export default defineEventHandler(async event => listCategories(await requireApiKey(event, 'blog.read')))
