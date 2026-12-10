export default defineEventHandler(event => runApiOperation(event, 'list_media', getQuery(event)))
