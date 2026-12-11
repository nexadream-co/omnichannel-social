import { listPublishedPosts, publicListQuery } from '../../../../core/blog/public'

export default defineEventHandler(event => listPublishedPosts(requestContext(event).db, validatedQuery(event, publicListQuery)))
