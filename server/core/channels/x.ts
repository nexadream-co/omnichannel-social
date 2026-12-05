import { createHash } from 'node:crypto'
import { x as caps } from '../../../shared/channels/x'
import { env } from '../env'
import { ChannelError, type AdapterCtx, type AdapterError, type ChannelAdapter, type PlatformPostState } from './adapter'
import { basicAuth, httpRequest, PlatformHttpError, retryAfterFrom } from './http-client'

/**
 * X API v2 with OAuth 2.0 (Authorization Code + PKCE), docs/PLATFORM-CONSTRAINTS.md. Pay-per-use: every post costs
 * credits (more with a link), every read too, so reads are kept to reconcile and the daily insights sync.
 * Media is uploaded by us in chunks (initialize → append → finalize → status), so it needs no public URL.
 */
const SCOPES = ['tweet.read', 'tweet.write', 'users.read', 'media.write', 'offline.access']
const API = 'https://api.x.com/2'
const VERSION = '2'
/** X asks for segments of at most 5 MB. */
const CHUNK_BYTES = 4 * 1024 * 1024
const NOT_FOUND = 'https://api.twitter.com/2/problems/resource-not-found'

interface TokenResponse { access_token: string, refresh_token?: string, expires_in?: number, scope?: string }
interface Tweet { id: string, text: string, created_at?: string, entities?: { urls?: { url: string, expanded_url?: string }[] }, public_metrics?: Record<string, number> }

const bearer = (c: AdapterCtx) => c.account.accessToken

async function token(fetchImpl: typeof fetch, form: Record<string, string>) {
  const config = env()
  const { data } = await httpRequest<TokenResponse>({
    fetch: fetchImpl, url: `${API}/oauth2/token`, method: 'POST', form: { ...form, client_id: config.X_CLIENT_ID },
    headers: { authorization: basicAuth(config.X_CLIENT_ID, config.X_CLIENT_SECRET) }
  })
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    tokenExpiresAt: new Date(Date.now() + (data.expires_in ?? 7200) * 1000),
    scopes: (data.scope ?? SCOPES.join(' ')).split(' ').filter(Boolean)
  }
}

/** X shortens links to t.co and escapes &, < and >: undo both so captions compare with what we sent. */
function plainText(tweet: Tweet): string {
  let text = tweet.text
  for (const url of tweet.entities?.urls ?? []) if (url.expanded_url) text = text.split(url.url).join(url.expanded_url)
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

function permalink(username: unknown, id: string) {
  return `https://x.com/${typeof username === 'string' && username ? username : 'i'}/status/${id}`
}

/** Reads the file from our media URL and hands it over in segments of CHUNK_BYTES, without holding the whole video. */
async function* segments(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  let buffer: Uint8Array<ArrayBuffer> = new Uint8Array(0)
  for await (const piece of body as unknown as AsyncIterable<Uint8Array>) {
    const next = new Uint8Array(buffer.length + piece.length)
    next.set(buffer)
    next.set(piece, buffer.length)
    buffer = next
    while (buffer.length >= CHUNK_BYTES) {
      yield buffer.slice(0, CHUNK_BYTES)
      buffer = buffer.slice(CHUNK_BYTES)
    }
  }
  if (buffer.length) yield buffer
}

async function upload(c: AdapterCtx, item: { url: string, kind: 'image' | 'video' }, altText?: string): Promise<string> {
  let source: Response
  try {
    source = await c.fetch(item.url, { signal: AbortSignal.timeout(120_000) })
  } catch (error) {
    throw new ChannelError({ kind: 'transient', code: 'MEDIA_DOWNLOAD', message: `Could not read media: ${(error as Error).message}` })
  }
  if (!source.ok || !source.body) throw new ChannelError({ kind: 'transient', code: 'MEDIA_DOWNLOAD', message: `Media URL answered ${source.status}` })
  const mime = source.headers.get('content-type')?.split(';')[0]?.trim() || (item.kind === 'video' ? 'video/mp4' : 'image/jpeg')
  let totalBytes = Number(source.headers.get('content-length'))
  let body: ReadableStream<Uint8Array> = source.body
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
    // No length header: read it all first (photos, mostly).
    const bytes = new Uint8Array(await source.arrayBuffer())
    totalBytes = bytes.length
    body = new Blob([bytes]).stream()
  }
  const init = await httpRequest<{ data: { id: string } }>({
    fetch: c.fetch, url: `${API}/media/upload/initialize`, method: 'POST', bearer: bearer(c),
    json: { media_type: mime, total_bytes: totalBytes, media_category: item.kind === 'video' ? 'tweet_video' : 'tweet_image' }
  })
  const mediaId = init.data.data.id
  let index = 0
  for await (const segment of segments(body)) {
    const form = new FormData()
    form.set('segment_index', String(index))
    form.set('media', new Blob([segment], { type: 'application/octet-stream' }))
    await httpRequest({ fetch: c.fetch, url: `${API}/media/upload/${mediaId}/append`, method: 'POST', bearer: bearer(c), raw: form, timeoutMs: 120_000 })
    index++
  }
  await httpRequest({ fetch: c.fetch, url: `${API}/media/upload/${mediaId}/finalize`, method: 'POST', bearer: bearer(c) })
  if (altText && item.kind === 'image') {
    await httpRequest({ fetch: c.fetch, url: `${API}/media/metadata`, method: 'POST', bearer: bearer(c), json: { id: mediaId, metadata: { alt_text: { text: altText.slice(0, 1000) } } } })
      .catch(error => c.log.warn('x.alt_text_failed', { error }))
  }
  return mediaId
}

export function classifyXError(error: unknown): AdapterError {
  if (error instanceof ChannelError) return error.detail
  if (!(error instanceof PlatformHttpError)) return { kind: 'transient', message: error instanceof Error ? error.message : String(error) }
  const body = error.body as { title?: string, detail?: string, type?: string, error?: string, error_description?: string, errors?: { message?: string, code?: number }[] } | null
  const message = body?.detail ?? body?.error_description ?? body?.errors?.[0]?.message ?? body?.title ?? error.message
  const base = { code: body?.title ?? body?.error ?? (body?.errors?.[0]?.code ? String(body.errors[0].code) : undefined), message }
  if (error.isNetwork || error.status >= 500) return { ...base, kind: 'transient' }
  if (error.status === 401 || body?.error === 'invalid_grant' || body?.error === 'invalid_request') return { ...base, kind: 'auth' }
  if (error.status === 429) return { ...base, kind: 'rate_limit', retryAfter: retryAfterFrom(error.headers, 15 * 60_000) }
  // Our prepaid credits ran out: nothing the creator can fix, so wait and try again later.
  if (error.status === 402) return { ...base, kind: 'quota', retryAfter: new Date(Date.now() + 3_600_000) }
  if (error.status === 403 && /scope|permission|suspend|locked/i.test(message)) return { ...base, kind: 'auth' }
  if (error.status === 400 || error.status === 403) return { ...base, kind: 'validation' }
  return { ...base, kind: 'permanent' }
}

export const xAdapter: ChannelAdapter = {
  caps,
  apiVersion: VERSION,
  isConfigured: () => Boolean(env().X_CLIENT_ID && env().X_CLIENT_SECRET),

  oauth: {
    authorizeUrl(state, redirectUri, options) {
      if (!options?.pkceVerifier) throw new ChannelError({ kind: 'permanent', code: 'NO_PKCE', message: 'X needs a PKCE verifier' })
      const params = new URLSearchParams({
        response_type: 'code', client_id: env().X_CLIENT_ID, redirect_uri: redirectUri, scope: SCOPES.join(' '), state,
        code_challenge: pkceChallenge(options.pkceVerifier), code_challenge_method: 'S256'
      })
      return `https://x.com/i/oauth2/authorize?${params}`
    },
    async exchange(code, redirectUri, fetchImpl, options) {
      if (!options?.pkceVerifier) throw new ChannelError({ kind: 'auth', code: 'NO_PKCE', message: 'X needs a PKCE verifier' })
      const tokens = await token(fetchImpl, { code, grant_type: 'authorization_code', redirect_uri: redirectUri, code_verifier: options.pkceVerifier })
      const { data } = await httpRequest<{ data: { id: string, name?: string, username: string, profile_image_url?: string } }>({
        fetch: fetchImpl, url: `${API}/users/me`, query: { 'user.fields': 'profile_image_url' }, bearer: tokens.accessToken
      })
      return [{
        externalId: data.data.id,
        username: data.data.username,
        avatarUrl: data.data.profile_image_url ?? null,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAt: tokens.tokenExpiresAt,
        scopes: tokens.scopes,
        meta: { username: data.data.username, name: data.data.name ?? null }
      }]
    },
    // X refresh tokens are single-use: the caller stores the new one under a row lock (refreshAccountToken).
    async refresh(current, fetchImpl) {
      if (!current.refreshToken) throw new ChannelError({ kind: 'auth', code: 'NO_REFRESH_TOKEN', message: 'X refresh token missing' })
      const tokens = await token(fetchImpl, { grant_type: 'refresh_token', refresh_token: current.refreshToken })
      return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? current.refreshToken, tokenExpiresAt: tokens.tokenExpiresAt }
    }
  },

  /** Uploading is safe to repeat (an unused upload just expires), so it lives here and not in publish. */
  async prepare(c, t) {
    if (t.format === 'text' || !t.media.length) return { ready: true }
    const ids: string[] = []
    for (const item of t.media) ids.push(await upload(c, item, t.options.altText))
    return { containerIds: ids }
  },

  async checkStatus(c, containerIds) {
    for (const id of containerIds) {
      const { data } = await httpRequest<{ data?: { processing_info?: { state: string, error?: { message?: string, name?: string } } } }>({
        fetch: c.fetch, url: `${API}/media/upload`, query: { command: 'STATUS', media_id: id }, bearer: bearer(c)
      })
      const info = data.data?.processing_info
      if (!info || info.state === 'succeeded') continue
      if (info.state === 'failed') return { kind: 'validation', code: info.error?.name ?? 'MEDIA_FAILED', message: info.error?.message ?? `Media ${id} failed processing` }
      return 'pending'
    }
    return 'ready'
  },

  async publish(c, t, containerIds) {
    const { data } = await httpRequest<{ data: { id: string } }>({
      fetch: c.fetch, url: `${API}/tweets`, method: 'POST', bearer: bearer(c), timeoutMs: 30_000,
      json: { text: t.caption, ...(containerIds.length ? { media: { media_ids: containerIds } } : {}) }
    })
    const id = data.data.id
    if (t.options.firstComment) {
      await httpRequest({ fetch: c.fetch, url: `${API}/tweets`, method: 'POST', bearer: bearer(c), json: { text: t.options.firstComment, reply: { in_reply_to_tweet_id: id } } })
        .catch(error => c.log.warn('x.first_reply_failed', { error }))
    }
    return { externalId: id, permalink: permalink(c.account.meta.username, id) }
  },

  async findRecent(c, since) {
    const { data } = await httpRequest<{ data?: Tweet[] }>({
      fetch: c.fetch, url: `${API}/users/${c.account.externalId}/tweets`, bearer: bearer(c),
      query: { 'max_results': 10, 'start_time': since.toISOString(), 'tweet.fields': 'created_at,entities', 'exclude': 'replies,retweets' }
    })
    return (data.data ?? []).map(t => ({ externalId: t.id, caption: plainText(t), ts: new Date(t.created_at ?? Date.now()), permalink: permalink(c.account.meta.username, t.id) }))
  },

  async fetchPostStates(c, externalIds) {
    const rows: PlatformPostState[] = []
    for (let i = 0; i < externalIds.length; i += 100) {
      const batch = externalIds.slice(i, i + 100)
      const { data } = await httpRequest<{ data?: Tweet[], errors?: { resource_id?: string, value?: string, type?: string }[] }>({
        fetch: c.fetch, url: `${API}/tweets`, bearer: bearer(c), query: { 'ids': batch.join(','), 'tweet.fields': 'public_metrics,entities' }
      })
      for (const tweet of data.data ?? []) {
        const m = tweet.public_metrics ?? {}
        rows.push({ externalId: tweet.id, caption: plainText(tweet), permalink: permalink(c.account.meta.username, tweet.id), metrics: { views: m.impression_count ?? 0, likes: m.like_count ?? 0, comments: m.reply_count ?? 0, reposts: m.retweet_count ?? 0, quotes: m.quote_count ?? 0 } })
      }
      for (const problem of data.errors ?? []) {
        const id = problem.resource_id ?? problem.value
        if (id && problem.type === NOT_FOUND) rows.push({ externalId: id, removed: true })
      }
    }
    return rows
  },

  normalizeError: classifyXError
}

/** S256 code challenge for a PKCE verifier. */
export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}
