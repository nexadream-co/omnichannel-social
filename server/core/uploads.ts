import { randomBytes } from 'node:crypto'
import { IMAGE_EXTENSIONS, SMALL_IMAGE_MAX_BYTES } from '../../shared/utils/uploads'
import { appError } from './errors'
import { sniffImageType, stripJpegMetadata } from './images'
import { safeFetch, SafeFetchError } from './net/safe-fetch'
import { storage } from './services/storage'

/**
 * Small images (avatars, product images, CMS) through the server (docs/blueprint/16 §1.2).
 * The type is sniffed from bytes, the name is generated, EXIF is stripped. The client filename never reaches the key.
 */
export async function handleUpload(prefix: string, data: Uint8Array, options: { maxBytes?: number } = {}) {
  const maxBytes = Math.min(options.maxBytes ?? SMALL_IMAGE_MAX_BYTES, SMALL_IMAGE_MAX_BYTES)
  if (!data.length) throw appError(400, 'Pilih gambar terlebih dahulu.', 'VALIDATION_FAILED', { field: 'file' })
  if (data.length > maxBytes) {
    throw appError(400, `Ukuran gambar maksimal ${Math.round(maxBytes / 1024)} KB.`, 'VALIDATION_FAILED', { field: 'file' })
  }
  const contentType = sniffImageType(data)
  if (!contentType) throw appError(400, 'Format gambar harus JPG, PNG, WebP atau GIF.', 'VALIDATION_FAILED', { field: 'file' })
  const body = contentType === 'image/jpeg' ? stripJpegMetadata(data) : data
  const key = `${prefix.replace(/\/?$/, '/')}${Date.now()}-${randomBytes(6).toString('hex')}.${IMAGE_EXTENSIONS[contentType]}`
  const { url } = await storage().upload({ key, body, contentType })
  return { key, url, size: body.length, contentType }
}

/** Copies an image from another site (https only, private addresses refused) into our storage, like an upload. */
export async function importImageFromUrl(prefix: string, url: string) {
  try {
    const response = await safeFetch(url, { maxBytes: SMALL_IMAGE_MAX_BYTES, timeoutMs: 10_000, accept: 'image/*' })
    return await handleUpload(prefix, response.body)
  } catch (error) {
    if (error instanceof SafeFetchError) {
      const message = error.reason === 'too_large' ? `Gambar di alamat itu lebih dari ${SMALL_IMAGE_MAX_BYTES / 1024 / 1024} MB.` : 'Gambar di alamat itu tidak bisa diambil. Periksa alamatnya, atau unduh lalu unggah gambarnya.'
      throw appError(400, message, 'VALIDATION_FAILED', { field: 'url' })
    }
    throw error
  }
}
