import { deleteTag } from '../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requirePermission(event, 'blog.write')
  await deleteTag(ctx, getRouterParam(event, 'id') ?? '')
  return { ok: true }
})
