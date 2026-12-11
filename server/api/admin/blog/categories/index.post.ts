import { categorySchema, createCategory } from '../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'blog.write')
  return createCategory(ctx, await readValidatedJson(event, categorySchema))
})
