import { categorySchema, createCategory } from '../../../../../core/blog/service'

export default defineEventHandler(async (event) => {
  const ctx = await requireApiKey(event, 'blog.write')
  setResponseStatus(event, 201)
  return createCategory(ctx, await readValidatedJson(event, categorySchema))
})
