import { deleteCategory } from '../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'blog.write')
  await deleteCategory(ctx, getRouterParam(event, 'id') ?? '')
  return { ok: true }
})
