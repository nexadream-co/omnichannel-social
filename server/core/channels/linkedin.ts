import { linkedin as caps } from '../../../shared/channels/linkedin'
import { env } from '../env'
import { ChannelError, type AdapterCtx, type AdapterError, type ChannelAdapter } from './adapter'
import { httpRequest, PlatformHttpError, retryAfterFrom } from './http-client'

/**
 * LinkedIn: "Sign In with LinkedIn using OpenID Connect" + "Share on LinkedIn" (`openid profile w_member_social`),
 * posting as the member through the versioned Posts API, docs/PLATFORM-CONSTRAINTS.md. Media is uploaded by us in
 * `prepare` (images: one PUT; videos: the parts LinkedIn asks for, then finalize), so it needs no public URL.
 * Standard apps can't read member posts back (`r_member_social` is closed), so `findRecent` finds nothing and a lost
 * publish answer ends as "check your account" instead of a guess. Tokens last 60 days; most apps get no refresh token.
 */
const SCOPES = ['openid', 'profile', 'w_member_social']
const REST = 'https://api.linkedin.com/rest'

interface TokenResponse { access_token: string, expires_in?: number, refresh_token?: string, scope?: string }

const author = (c: AdapterCtx) => `urn:li:person:${c.account.externalId}`
const restHeaders = () => ({ 'linkedin-version': env().LINKEDIN_API_VERSION, 'x-restli-protocol-version': '2.0.0' })

async function token(fetchImpl: typeof fetch, form: Record<string, string>) {
  const config = env()
  const { data } = await httpRequest<TokenResponse>({
    fetch: fetchImpl, url: 'https://www.linkedin.com/oauth/v2/accessToken', method: 'POST',
    form: { ...form, client_id: config.LINKEDIN_CLIENT_ID, client_secret: config.LINKEDIN_CLIENT_SECRET }
  })
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    tokenExpiresAt: new Date(Date.now() + (data.expires_in ?? 60 * 86_400) * 1000),
    scopes: (data.scope ?? SCOPES.join(' ')).split(/[ ,]/).filter(Boolean)
  }
}

/**
 * The caption in LinkedIn's "little text" format: its reserved characters are escaped (unescaped ones can cut the
 * post short), and #tags become hashtag templates so they still link.
 */
export function linkedinCommentary(caption: string): string {
  const escape = (text: string) => text.replace(/[\\|{}@[\]()<>#*_~]/g, ch => `\\${ch}`)
  const parts: string[] = []
  let last = 0
  for (const match of caption.matchAll(/(^|[^\p{L}\p{N}_&])#([\p{L}\p{N}_]+)/gu)) {
    const start = match.index! + match[1]!.length
    parts.push(escape(caption.slice(last, start)), `{hashtag|\\#|${escape(match[2]!)}}`)
    last = start + 1 + match[2]!.length
  }
  parts.push(escape(caption.slice(last)))
  return parts.join('')
}

async function download(c: AdapterCtx, url: string) {
  let source: Response
  try {
    source = await c.fetch(url, { signal: AbortSignal.timeout(120_000) })
  } catch (error) {
    throw new ChannelError({ kind: 'transient', code: 'MEDIA_DOWNLOAD', message: `Could not read media: ${(error as Error).message}` })
  }
  if (!source.ok || !source.body) throw new ChannelError({ kind: 'transient', code: 'MEDIA_DOWNLOAD', message: `Media URL answered ${source.status}` })
  return source
}

/** Reads exactly `n` bytes (fewer only at the end of the stream) from a stream reader, keeping what is left over. */
function byteReader(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader()
  let pending: Uint8Array<ArrayBuffer> = new Uint8Array(0)
  return async (n: number): Promise<Uint8Array<ArrayBuffer>> => {
    while (pending.length < n) {
      const { done, value } = await reader.read()
      if (done) break
      const next = new Uint8Array(pending.length + value.length)
      next.set(pending)
      next.set(value, pending.length)
      pending = next
    }
    const out = pending.slice(0, n)
    pending = pending.slice(n)
    return out
  }
}

async function uploadImage(c: AdapterCtx, url: string): Promise<string> {
  const { data } = await httpRequest<{ value: { uploadUrl: string, image: string } }>({
    fetch: c.fetch, url: `${REST}/images`, method: 'POST', query: { action: 'initializeUpload' }, bearer: c.account.accessToken, headers: restHeaders(),
    json: { initializeUploadRequest: { owner: author(c) } }
  })
  const bytes = new Uint8Array(await (await download(c, url)).arrayBuffer())
  await httpRequest({ fetch: c.fetch, url: data.value.uploadUrl, method: 'PUT', bearer: c.account.accessToken, raw: bytes, headers: { 'content-type': 'application/octet-stream' }, timeoutMs: 120_000 })
  return data.value.image
}

async function uploadVideo(c: AdapterCtx, url: string): Promise<string> {
  const source = await download(c, url)
  let size = Number(source.headers.get('content-length'))
  let body: ReadableStream<Uint8Array> = source.body!
  if (!Number.isFinite(size) || size <= 0) {
    const bytes = new Uint8Array(await source.arrayBuffer())
    size = bytes.length
    body = new Blob([bytes]).stream()
  }
  const { data } = await httpRequest<{ value: { video: string, uploadToken?: string, uploadInstructions: { uploadUrl: string, firstByte: number, lastByte: number }[] } }>({
    fetch: c.fetch, url: `${REST}/videos`, method: 'POST', query: { action: 'initializeUpload' }, bearer: c.account.accessToken, headers: restHeaders(),
    json: { initializeUploadRequest: { owner: author(c), fileSizeBytes: size, uploadCaptions: false, uploadThumbnail: false } }
  })
  const read = byteReader(body)
  const etags: string[] = []
  for (const part of [...data.value.uploadInstructions].sort((a, b) => a.firstByte - b.firstByte)) {
    const chunk = await read(part.lastByte - part.firstByte + 1)
    const response = await httpRequest({ fetch: c.fetch, url: part.uploadUrl, method: 'PUT', raw: chunk, headers: { 'content-type': 'application/octet-stream' }, timeoutMs: 120_000 })
    const etag = response.headers.get('etag')
    if (!etag) throw new ChannelError({ kind: 'transient', code: 'NO_ETAG', message: 'LinkedIn returned no ETag for a video part' })
    etags.push(etag)
  }
  await httpRequest({
    fetch: c.fetch, url: `${REST}/videos`, method: 'POST', query: { action: 'finalizeUpload' }, bearer: c.account.accessToken, headers: restHeaders(),
    json: { finalizeUploadRequest: { video: data.value.video, uploadToken: data.value.uploadToken ?? '', uploadedPartIds: etags } }
  })
  return data.value.video
}

export function classifyLinkedInError(error: unknown): AdapterError {
  if (error instanceof ChannelError) return error.detail
  if (!(error instanceof PlatformHttpError)) return { kind: 'transient', message: error instanceof Error ? error.message : String(error) }
  const body = error.body as { message?: string, code?: string, serviceErrorCode?: number, error?: string, error_description?: string } | null
  const base = { code: body?.code ?? body?.error ?? (body?.serviceErrorCode ? String(body.serviceErrorCode) : undefined), message: body?.message ?? body?.error_description ?? error.message }
  if (error.isNetwork || error.status >= 500) return { ...base, kind: 'transient' }
  if (error.status === 401 || body?.error === 'invalid_grant') return { ...base, kind: 'auth' }
  if (error.status === 429) return { ...base, kind: 'rate_limit', retryAfter: retryAfterFrom(error.headers, 3_600_000) }
  if (error.status === 403) return { ...base, kind: /duplicate/i.test(base.message) ? 'validation' : 'auth' }
  if (error.status === 400 || error.status === 409 || error.status === 422) return { ...base, kind: 'validation' }
  return { ...base, kind: 'permanent' }
}

export const linkedinAdapter: ChannelAdapter = {
  caps,
  apiVersion: 'rest',
  isConfigured: () => Boolean(env().LINKEDIN_CLIENT_ID && env().LINKEDIN_CLIENT_SECRET),

  oauth: {
    authorizeUrl(state, redirectUri) {
      const params = new URLSearchParams({ response_type: 'code', client_id: env().LINKEDIN_CLIENT_ID, redirect_uri: redirectUri, state, scope: SCOPES.join(' ') })
      return `https://www.linkedin.com/oauth/v2/authorization?${params}`
    },
    async exchange(code, redirectUri, fetchImpl) {
      const tokens = await token(fetchImpl, { grant_type: 'authorization_code', code, redirect_uri: redirectUri })
      const { data } = await httpRequest<{ sub: string, name?: string, picture?: string }>({ fetch: fetchImpl, url: 'https://api.linkedin.com/v2/userinfo', bearer: tokens.accessToken })
      return [{
        externalId: data.sub,
        username: data.name ?? null,
        avatarUrl: data.picture ?? null,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAt: tokens.tokenExpiresAt,
        scopes: tokens.scopes,
        meta: { name: data.name ?? null }
      }]
    },
    /**
     * Only apps LinkedIn has approved for it get refresh tokens. Without one the token is kept as it is until it runs
     * out; then the account asks to be reconnected like any other expired login.
     */
    async refresh(current, fetchImpl) {
      if (!current.refreshToken) {
        if (current.tokenExpiresAt && current.tokenExpiresAt.getTime() <= Date.now()) throw new ChannelError({ kind: 'auth', code: 'TOKEN_EXPIRED', message: 'LinkedIn token expired (no refresh token)' })
        return current
      }
      const tokens = await token(fetchImpl, { grant_type: 'refresh_token', refresh_token: current.refreshToken })
      return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? current.refreshToken, tokenExpiresAt: tokens.tokenExpiresAt }
    }
  },

  /** Uploading is safe to repeat (an unused upload is never shown), so it lives here and not in publish. */
  async prepare(c, t) {
    if (t.format === 'text' || !t.media.length) return { ready: true }
    const ids: string[] = []
    for (const item of t.media) ids.push(item.kind === 'video' ? await uploadVideo(c, item.url) : await uploadImage(c, item.url))
    return { containerIds: ids }
  },

  async checkStatus(c, containerIds) {
    for (const urn of containerIds) {
      const kind = urn.startsWith('urn:li:video:') ? 'videos' : 'images'
      const { data } = await httpRequest<{ status?: string }>({ fetch: c.fetch, url: `${REST}/${kind}/${encodeURIComponent(urn)}`, bearer: c.account.accessToken, headers: restHeaders() })
      if (data.status === 'PROCESSING_FAILED') return { kind: 'validation', code: 'MEDIA_FAILED', message: `LinkedIn could not process ${urn}` }
      if (data.status !== 'AVAILABLE') return 'pending'
    }
    return 'ready'
  },

  async publish(c, t, containerIds) {
    const content = containerIds.length > 1
      ? { multiImage: { images: containerIds.map(id => ({ id, altText: t.options.altText?.slice(0, 4086) ?? '' })) } }
      : containerIds.length === 1 ? { media: { id: containerIds[0], ...(t.options.altText && !containerIds[0]!.startsWith('urn:li:video:') ? { altText: t.options.altText.slice(0, 4086) } : {}) } } : undefined
    const response = await httpRequest<unknown>({
      fetch: c.fetch, url: `${REST}/posts`, method: 'POST', bearer: c.account.accessToken, headers: restHeaders(), timeoutMs: 30_000,
      json: {
        author: author(c),
        commentary: linkedinCommentary(t.caption),
        visibility: 'PUBLIC',
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        ...(content ? { content } : {}),
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false
      }
    })
    const urn = response.headers.get('x-restli-id') ?? response.headers.get('x-linkedin-id')
    // The post went out (201) even if the id header is missing: say so, never throw (a throw would read as "unknown").
    if (!urn) return { externalId: `unknown:${Date.now()}` }
    return { externalId: urn, permalink: `https://www.linkedin.com/feed/update/${urn}/` }
  },

  async findRecent() {
    return []
  },

  normalizeError: classifyLinkedInError
}
