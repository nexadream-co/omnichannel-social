export default defineEventHandler(event => runApiOperation(event, 'list_posts', getQuery(event)))
