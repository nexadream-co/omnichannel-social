export default defineEventHandler(event => runApiOperation(event, 'delete_post', { postId: getRouterParam(event, 'id') }))
