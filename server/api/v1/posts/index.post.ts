export default defineEventHandler(async (event) => {
  const post = await runApiOperation(event, 'create_post', await apiJsonBody(event))
  setResponseStatus(event, 201)
  return post
})
