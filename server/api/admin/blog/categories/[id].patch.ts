import { categoryPatchSchema, updateCategory } from '../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'blog.write')
  return updateCategory(ctx, getRouterParam(event, 'id') ?? '', await readValidatedJson(event, categoryPatchSchema))
})
