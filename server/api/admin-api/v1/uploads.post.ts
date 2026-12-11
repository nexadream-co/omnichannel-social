import { z } from 'zod'
import { handleUpload, importImageFromUrl } from '../../../core/uploads'

/** An image for an article: multipart `file`, or JSON `{ url }` to copy one from another site. Returns our URL. */
export default defineEventHandler(async (event) => {
  await requireApiKey(event, 'blog.write')
  if ((getRequestHeader(event, 'content-type') || '').includes('application/json')) {
    const { url } = await readValidatedJson(event, z.object({ url: z.url({ protocol: /^https$/, message: 'Alamat gambar harus diawali https://.' }) }))
    return importImageFromUrl('blog/', url)
  }
  return handleUpload('blog/', await readUploadedFile(event))
})
