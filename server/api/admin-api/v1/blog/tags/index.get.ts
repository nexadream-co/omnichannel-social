import { listTags, tagListQuery } from '../../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requireApiKey(event, 'blog.read')
  return listTags(ctx, validatedQuery(event, tagListQuery))
})
