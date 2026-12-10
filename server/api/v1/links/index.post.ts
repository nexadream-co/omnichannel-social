export default defineEventHandler(async (event) => {
  const link = await runApiOperation(event, 'create_product_link', await apiJsonBody(event))
  setResponseStatus(event, 201)
  return link
})
