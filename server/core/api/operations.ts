import { z } from 'zod'
import type { WorkspaceContext } from '../context'
import type { Database } from '../db/client'
import { kick } from '../jobs'
import { createLink, getLink, linkSchema, listLinks } from '../links/service'
import { completeMediaUpload, getMedia, listMedia, presignMediaUpload, presignSchema } from '../media/service'
import { createPost, deletePost, getPost, listPosts, postInputSchema, postListQuerySchema } from '../publishing/service'
import { listSocialAccounts } from '../social-accounts'

/**
 * The public API surface (docs/ARCHITECTURE.md "API & MCP"): one list of operations served both as REST under
 * /api/v1 and as MCP tools under /api/mcp. Each runs the same core function the app uses, with the key's
 * WorkspaceContext, so roles, plan limits and validation are identical. Names are the MCP tool names.
 */
export interface ApiOperation<S extends z.ZodType = z.ZodType> {
  name: string
  title: string
  description: string
  input: S
  readOnly: boolean
  run: (ctx: WorkspaceContext, input: z.output<S>) => Promise<unknown>
}

const page = {
  page: z.coerce.number().int().min(1).default(1).describe('Halaman, mulai dari 1.'),
  limit: z.coerce.number().int().min(1).max(100).default(20).describe('Jumlah per halaman, maks 100.')
}
const listArgs = (input: { page: number, limit: number, search?: string }) => ({ page: input.page, limit: input.limit, offset: (input.page - 1) * input.limit, search: input.search ?? '' })
const kickJobs = (ctx: WorkspaceContext, ids: (string | null | undefined)[]) => {
  const jobIds = ids.filter((id): id is string => Boolean(id))
  if (jobIds.length) ctx.defer(kick({ ...ctx, db: ctx.db as Database }, jobIds))
}
const define = <S extends z.ZodType>(op: ApiOperation<S>) => op as unknown as ApiOperation

export const API_OPERATIONS: ApiOperation[] = [
  define({
    name: 'list_accounts',
    title: 'Daftar akun sosial',
    description: 'Lists the connected social accounts (Instagram, Threads, Facebook Page, TikTok, YouTube, X, LinkedIn). Use an account id as socialAccountId when creating a post. Only accounts with status "active" can publish.',
    input: z.object({}),
    readOnly: true,
    run: async (ctx) => {
      const { items } = await listSocialAccounts(ctx)
      return { items: items.map(({ id, platform, username, status }) => ({ id, platform, username, status })) }
    }
  }),
  define({
    name: 'list_posts',
    title: 'Daftar postingan',
    description: 'Lists posts, newest first. Filter by tab (scheduled, draft, published, failed, all), platform or a caption search.',
    input: postListQuerySchema.extend({ search: z.string().max(200).optional().describe('Search in the caption.'), ...page }),
    readOnly: true,
    run: (ctx, input) => listPosts(ctx, { ...input, ...listArgs(input) })
  }),
  define({
    name: 'get_post',
    title: 'Detail postingan',
    description: 'One post with its targets (one per account), each target\'s status, error and published link.',
    input: z.object({ postId: z.string().min(1) }),
    readOnly: true,
    run: (ctx, input) => getPost(ctx, input.postId)
  }),
  define({
    name: 'create_post',
    title: 'Buat postingan',
    description: 'Creates a post for one or more accounts. mode "schedule" needs scheduledAt (ISO 8601 with offset, e.g. 2026-12-24T19:00:00+07:00); "now" publishes right away; "draft" only saves it. Attach media by mediaIds from list_media or create_media_upload (they must be ready). Captions may contain product short links from list_product_links. If a platform rule is broken the error lists the issues per account.',
    input: postInputSchema.omit({ ideaId: true }),
    readOnly: false,
    run: async (ctx, input) => {
      const result = await createPost(ctx, input)
      if (result.kick) kickJobs(ctx, result.jobIds)
      return getPost(ctx, result.postId)
    }
  }),
  define({
    name: 'delete_post',
    title: 'Hapus postingan',
    description: 'Deletes a post that is a draft, scheduled or failed. Something already published stays on the platform.',
    input: z.object({ postId: z.string().min(1) }),
    readOnly: false,
    run: (ctx, input) => deletePost(ctx, input.postId)
  }),
  define({
    name: 'list_product_links',
    title: 'Daftar link produk',
    description: 'Lists saved affiliate product links with their tracked short link (shortUrl) and clicks in the last 7 days. Put shortUrl in a caption to track clicks.',
    input: z.object({ search: z.string().max(200).optional(), archived: z.enum(['true', 'false']).optional(), ...page }),
    readOnly: true,
    run: (ctx, input) => listLinks(ctx, { ...listArgs(input), archived: input.archived })
  }),
  define({
    name: 'create_product_link',
    title: 'Tambah link produk',
    description: 'Saves an affiliate product link (https) and returns it with its tracked short link. Title, photo and price fill in automatically from the product page when left out.',
    input: linkSchema.pick({ destinationUrl: true, title: true, priceIdr: true, tags: true, showInBio: true }),
    readOnly: false,
    run: async (ctx, input) => {
      const result = await createLink(ctx, input)
      kickJobs(ctx, [result.jobId])
      return getLink(ctx, result.link.id)
    }
  }),
  define({
    name: 'list_media',
    title: 'Daftar media',
    description: 'Lists photos and videos in the media library. Only items with status "ready" can be attached to a post.',
    input: z.object({ kind: z.enum(['image', 'video']).optional(), ready: z.coerce.boolean().optional().describe('Only ready items.'), ...page }),
    readOnly: true,
    run: (ctx, input) => listMedia(ctx, { ...listArgs(input), kind: input.kind ?? null, readyOnly: input.ready ?? false })
  }),
  define({
    name: 'get_media',
    title: 'Detail media',
    description: 'One media item with its status (uploading, processing, ready, failed) and links.',
    input: z.object({ mediaId: z.string().min(1) }),
    readOnly: true,
    run: (ctx, input) => getMedia(ctx, input.mediaId)
  }),
  define({
    name: 'create_media_upload',
    title: 'Mulai unggah media',
    description: 'Step 1 of 2 to upload a photo or video: returns mediaId and a one-time uploadUrl. PUT the file bytes to uploadUrl with the returned uploadHeaders within 15 minutes, then call complete_media_upload.',
    input: presignSchema.pick({ filename: true, mime: true, bytes: true }),
    readOnly: false,
    run: (ctx, input) => presignMediaUpload(ctx, input)
  }),
  define({
    name: 'complete_media_upload',
    title: 'Selesaikan unggah media',
    description: 'Step 2 of 2: tells Socialz.id the file was uploaded. Processing takes seconds for photos and up to a few minutes for videos; poll get_media until status is "ready".',
    input: z.object({ mediaId: z.string().min(1) }),
    readOnly: false,
    run: async (ctx, input) => {
      const { jobId } = await completeMediaUpload(ctx, input.mediaId)
      kickJobs(ctx, [jobId])
      return getMedia(ctx, input.mediaId)
    }
  })
]

export function findOperation(name: string): ApiOperation | undefined {
  return API_OPERATIONS.find(op => op.name === name)
}
