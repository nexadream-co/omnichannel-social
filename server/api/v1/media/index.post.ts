/** Step 1 of an upload: returns mediaId + uploadUrl; PUT the bytes there, then POST /api/v1/media/:id/complete. */
export default defineEventHandler(async (event) => {
  const upload = await runApiOperation(event, 'create_media_upload', await apiJsonBody(event))
  setResponseStatus(event, 201)
  return upload
})
