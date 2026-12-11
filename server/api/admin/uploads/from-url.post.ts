import { z } from 'zod'
import { importImageFromUrl } from '../../../core/uploads'

/** Copies an image from another site into our storage, so articles never depend on someone else's server. */
export default defineEventHandler(async (event) => {
  await requireStaffContext(event)
  const { url } = await readValidatedJson(event, z.object({ url: z.url({ protocol: /^https$/, message: 'Alamat gambar harus diawali https://.' }) }))
  return importImageFromUrl('staff/', url)
})
