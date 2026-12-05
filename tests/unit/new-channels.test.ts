import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defaultFormat } from '../../shared/channels/formats'
import { CHANNELS } from '../../shared/channels/registry'
import { countXChars, hasBlockingIssues, validateTarget } from '../../shared/channels/validate'
import type { AdapterCtx, ResolvedTarget } from '../../server/core/channels/adapter'
import { PlatformHttpError, quoteBigInts } from '../../server/core/channels/http-client'
import { classifyLinkedInError, linkedinAdapter, linkedinCommentary } from '../../server/core/channels/linkedin'
import { classifyTikTokError, tiktokAdapter } from '../../server/core/channels/tiktok'
import { classifyXError, pkceChallenge, xAdapter } from '../../server/core/channels/x'
import { classifyYouTubeError, youtubeAdapter, youtubeTitle } from '../../server/core/channels/youtube'
import { resetEnvCache } from '../../server/core/env'
import { createLogger } from '../../server/core/log'

interface Call { url: string, method: string, headers: Record<string, string>, body: unknown }
type Reply = { status?: number, json?: unknown, text?: string, headers?: Record<string, string>, bytes?: number }

/** A fetch that answers from a script and records every call. */
function scripted(replies: ((call: Call) => Reply)[]) {
  const calls: Call[] = []
  const impl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]))
    const call = { url: String(input), method: init.method ?? 'GET', headers, body: init.body }
    calls.push(call)
    const next = replies.shift()
    if (!next) throw new Error(`Unexpected call ${call.method} ${call.url}`)
    const reply = next(call)
    const body = reply.bytes !== undefined ? new Uint8Array(reply.bytes) : reply.text ?? (reply.json === undefined ? '' : JSON.stringify(reply.json))
    return new Response(body, { status: reply.status ?? 200, headers: reply.headers })
  }) as typeof fetch
  return { impl, calls }
}

const ctxFor = (impl: typeof fetch, meta: Record<string, unknown> = {}): AdapterCtx => ({
  account: { id: 'acc', platform: 'x', externalId: 'ext-1', accessToken: 'access', refreshToken: 'refresh', meta },
  fetch: impl,
  log: createLogger({ test: true })
})
const target = (overrides: Partial<ResolvedTarget> = {}): ResolvedTarget => ({ format: 'reel', caption: 'Racun skincare\nCek link di bio', media: [{ url: 'https://media.test/v.mp4', kind: 'video', coverMs: 1500 }], options: {}, ...overrides })

beforeAll(() => {
  Object.assign(process.env, { TIKTOK_CLIENT_KEY: 'tk', TIKTOK_CLIENT_SECRET: 'ts', X_CLIENT_ID: 'xid', X_CLIENT_SECRET: 'xs', YOUTUBE_CLIENT_ID: 'yid', YOUTUBE_CLIENT_SECRET: 'ys', LINKEDIN_CLIENT_ID: 'lid', LINKEDIN_CLIENT_SECRET: 'ls' })
  resetEnvCache()
})
afterAll(() => {
  Object.assign(process.env, { TIKTOK_CLIENT_KEY: '', TIKTOK_CLIENT_SECRET: '', X_CLIENT_ID: '', X_CLIENT_SECRET: '', YOUTUBE_CLIENT_ID: '', YOUTUBE_CLIENT_SECRET: '', LINKEDIN_CLIENT_ID: '', LINKEDIN_CLIENT_SECRET: '' })
  resetEnvCache()
})

describe('rules for the new channels', () => {
  it('counts like X: links are 23, emoji 2', () => {
    expect(countXChars('halo')).toBe(4)
    expect(countXChars('https://example.com/a/very/long/path?with=query')).toBe(23)
    expect(countXChars('mantap 🔥')).toBe(9)
    expect(hasBlockingIssues(validateTarget(CHANNELS.x, { format: 'text', caption: '🔥'.repeat(141) }, []))).toBe(true)
    expect(hasBlockingIssues(validateTarget(CHANNELS.x, { format: 'text', caption: '🔥'.repeat(140) }, []))).toBe(false)
  })
  it('TikTok asks for an audience, a promotion choice, and warns that links are not clickable', () => {
    const video = [{ kind: 'video' as const, mime: 'video/mp4', bytes: 1, durationMs: 10_000 }]
    expect(validateTarget(CHANNELS.tiktok, { format: 'reel', caption: 'x' }, video).map(i => i.code)).toEqual(['channel.tiktok.privacyRequired'])
    expect(validateTarget(CHANNELS.tiktok, { format: 'reel', caption: 'x', tiktok: { privacy: 'PUBLIC_TO_EVERYONE', disclose: true } }, video).map(i => i.code)).toEqual(['channel.tiktok.discloseChoice'])
    expect(validateTarget(CHANNELS.tiktok, { format: 'reel', caption: 'Beli https://s.id/a', tiktok: { privacy: 'PUBLIC_TO_EVERYONE' } }, video).map(i => i.code)).toEqual(['channel.tiktok.linkNotClickable'])
  })
  it('picks the right default format per platform', () => {
    const video = [{ kind: 'video' as const }]
    const photos = [{ kind: 'image' as const }, { kind: 'image' as const }]
    expect(defaultFormat('tiktok', [])).toBe('reel')
    expect(defaultFormat('tiktok', video)).toBe('reel')
    expect(defaultFormat('tiktok', photos)).toBe('carousel')
    expect(defaultFormat('youtube', video)).toBe('reel')
    expect(defaultFormat('x', video)).toBe('feed')
    expect(defaultFormat('x', [])).toBe('text')
  })
})

describe('TikTok adapter', () => {
  it('connects with the code and reads the profile', async () => {
    const { impl, calls } = scripted([
      () => ({ json: { access_token: 'at', expires_in: 86_400, open_id: 'open-1', refresh_token: 'rt', scope: 'user.info.basic,video.publish' } }),
      () => ({ json: { data: { user: { open_id: 'open-1', display_name: 'Rina', username: 'rina.shop', avatar_url: 'https://a/p.jpg' } }, error: { code: 'ok' } } })
    ])
    const [account] = await tiktokAdapter.oauth.exchange('code-1', 'https://app/cb', impl)
    expect(account).toMatchObject({ externalId: 'open-1', username: 'rina.shop', refreshToken: 'rt', scopes: ['user.info.basic', 'video.publish'] })
    expect(String(calls[0]!.body)).toContain('client_key=tk')
    expect(calls[1]!.headers.authorization).toBe('Bearer at')
  })
  it('checks the audience is still offered, then direct-posts from our media URL and returns a receipt', async () => {
    const { impl, calls } = scripted([
      () => ({ json: { data: { creator_nickname: 'Rina', privacy_level_options: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'] }, error: { code: 'ok' } } }),
      () => ({ json: { data: { publish_id: 'pub-1' }, error: { code: 'ok' } } })
    ])
    const t = target({ options: { tiktok: { privacy: 'PUBLIC_TO_EVERYONE', allowComments: true, disclose: true, brandedContent: true } } })
    await expect(tiktokAdapter.prepare(ctxFor(impl), t)).resolves.toEqual({ ready: true })
    await expect(tiktokAdapter.publish(ctxFor(impl), t, [])).resolves.toEqual({ receipt: 'v:pub-1' })
    const body = JSON.parse(String(calls[1]!.body))
    expect(body.source_info).toEqual({ source: 'PULL_FROM_URL', video_url: 'https://media.test/v.mp4' })
    expect(body.post_info).toMatchObject({ privacy_level: 'PUBLIC_TO_EVERYONE', disable_comment: false, disable_duet: true, brand_content_toggle: true, brand_organic_toggle: false, video_cover_timestamp_ms: 1500 })
  })
  it('refuses an audience TikTok no longer offers', async () => {
    const { impl } = scripted([() => ({ json: { data: { privacy_level_options: ['SELF_ONLY'] }, error: { code: 'ok' } } })])
    await expect(tiktokAdapter.prepare(ctxFor(impl), target({ options: { tiktok: { privacy: 'PUBLIC_TO_EVERYONE' } } }))).rejects.toMatchObject({ detail: { kind: 'validation', code: 'PRIVACY_NOT_ALLOWED' } })
  })
  it('photo posts carry a short title and the full caption', async () => {
    const { impl, calls } = scripted([() => ({ json: { data: { publish_id: 'pub-2' }, error: { code: 'ok' } } })])
    const caption = `${'Judul '.repeat(30)}\nisi`
    await tiktokAdapter.publish(ctxFor(impl), target({ format: 'carousel', caption, media: [{ url: 'https://m/1.jpg', kind: 'image' }, { url: 'https://m/2.jpg', kind: 'image' }], options: { tiktok: { privacy: 'SELF_ONLY' } } }), [])
    const body = JSON.parse(String(calls[0]!.body))
    expect([...body.post_info.title].length).toBeLessThanOrEqual(90)
    expect(body.post_info.description).toBe(caption)
    expect(body).toMatchObject({ post_mode: 'DIRECT_POST', media_type: 'PHOTO', source_info: { photo_images: ['https://m/1.jpg', 'https://m/2.jpg'] } })
  })
  it('confirms a receipt: pending, done (with or without a public id), failed', async () => {
    const answer = (data: unknown) => () => ({ json: { data, error: { code: 'ok' } } })
    const { impl } = scripted([
      answer({ status: 'PROCESSING_DOWNLOAD' }),
      // A raw int64, as TikTok sends it: must not be rounded.
      () => ({ text: '{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7300000000000000123]},"error":{"code":"ok"}}' }),
      answer({ status: 'PUBLISH_COMPLETE', publicaly_available_post_id: [] }),
      answer({ status: 'FAILED', fail_reason: 'duration_check_failed' })
    ])
    const c = ctxFor(impl, { username: 'rina.shop' })
    expect(await tiktokAdapter.finishPublish!(c, 'v:pub-1')).toBe('pending')
    expect(await tiktokAdapter.finishPublish!(c, 'v:pub-1')).toEqual({ externalId: '7300000000000000123', permalink: 'https://www.tiktok.com/@rina.shop/video/7300000000000000123' })
    expect(await tiktokAdapter.finishPublish!(c, 'p:pub-2')).toEqual({ externalId: 'publish:pub-2' })
    expect(await tiktokAdapter.finishPublish!(c, 'v:pub-3')).toMatchObject({ kind: 'validation', code: 'TIKTOK_DURATION_CHECK_FAILED' })
  })
  it('never calls a private-post receipt removed, and marks missing videos removed', async () => {
    const { impl, calls } = scripted([() => ({ json: { data: { videos: [{ id: '1', video_description: 'cap', view_count: 10, like_count: 2 }] }, error: { code: 'ok' } } })])
    const rows = await tiktokAdapter.fetchPostStates!(ctxFor(impl), ['1', '2', 'publish:abc'])
    expect(rows).toEqual([
      { externalId: '1', caption: 'cap', permalink: null, metrics: { views: 10, likes: 2, comments: 0, shares: 0 } },
      { externalId: '2', removed: true }
    ])
    expect(JSON.parse(String(calls[0]!.body))).toEqual({ filters: { video_ids: ['1', '2'] } })
  })
  it('keeps int64 ids exact', () => {
    expect(JSON.parse(quoteBigInts('{"a":[7300000000000000123, 1],"b":-12345678901234567,"c":"9999999999999999"}'))).toEqual({ a: ['7300000000000000123', 1], b: '-12345678901234567', c: '9999999999999999' })
  })
  it('classifies TikTok errors, including errors sent with HTTP 200', async () => {
    const { impl } = scripted([() => ({ json: { data: {}, error: { code: 'spam_risk_too_many_posts', message: 'cap' } } })])
    const error = await tiktokAdapter.publish(ctxFor(impl), target({ options: { tiktok: { privacy: 'SELF_ONLY' } } }), []).catch(e => e)
    expect(classifyTikTokError(error)).toMatchObject({ kind: 'quota', code: 'spam_risk_too_many_posts' })
    expect(classifyTikTokError(new PlatformHttpError(401, { error: { code: 'access_token_invalid' } }, null, 'x')).kind).toBe('auth')
    expect(classifyTikTokError(new PlatformHttpError(400, { error: 'invalid_grant', error_description: 'expired' }, null, 'x')).kind).toBe('auth')
    expect(classifyTikTokError(new PlatformHttpError(503, null, null, 'x')).kind).toBe('transient')
  })
})

describe('X adapter', () => {
  it('builds a PKCE authorize URL and exchanges the code with the verifier and Basic auth', async () => {
    const url = new URL(xAdapter.oauth.authorizeUrl('st', 'https://app/cb', { pkceVerifier: 'v'.repeat(43) }))
    expect(url.searchParams.get('code_challenge')).toBe(pkceChallenge('v'.repeat(43)))
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('scope')).toContain('offline.access')
    const { impl, calls } = scripted([
      () => ({ json: { access_token: 'at', refresh_token: 'rt', expires_in: 7200, scope: 'tweet.read tweet.write' } }),
      () => ({ json: { data: { id: '42', username: 'rinashop', name: 'Rina' } } })
    ])
    const [account] = await xAdapter.oauth.exchange('code', 'https://app/cb', impl, { pkceVerifier: 'v'.repeat(43) })
    expect(account).toMatchObject({ externalId: '42', username: 'rinashop', refreshToken: 'rt' })
    expect(calls[0]!.headers.authorization).toBe(`Basic ${Buffer.from('xid:xs').toString('base64')}`)
    expect(String(calls[0]!.body)).toContain(`code_verifier=${'v'.repeat(43)}`)
  })
  it('uploads a video in segments of at most 5 MB, then posts it with a first reply', async () => {
    const size = 9 * 1024 * 1024
    const { impl, calls } = scripted([
      () => ({ bytes: size, headers: { 'content-type': 'video/mp4', 'content-length': String(size) } }),
      () => ({ json: { data: { id: 'm1' } } }),
      () => ({ json: {} }), () => ({ json: {} }), () => ({ json: {} }),
      () => ({ json: { data: { id: 'm1', processing_info: { state: 'pending' } } } }),
      () => ({ json: { data: { processing_info: { state: 'in_progress' } } } }),
      () => ({ json: { data: { processing_info: { state: 'succeeded' } } } }),
      () => ({ json: { data: { id: 't1' } } }),
      () => ({ json: { data: { id: 't2' } } })
    ])
    const c = ctxFor(impl, { username: 'rinashop' })
    const t = target({ format: 'feed', caption: 'Cek https://s.id/a', options: { firstComment: 'Link: https://s.id/b' } })
    const prepared = await xAdapter.prepare(c, t)
    expect(prepared).toEqual({ containerIds: ['m1'] })
    expect(JSON.parse(String(calls[1]!.body))).toEqual({ media_type: 'video/mp4', total_bytes: size, media_category: 'tweet_video' })
    const appends = calls.filter(call => call.url.endsWith('/append'))
    expect(appends).toHaveLength(3)
    expect(appends.map(a => (a.body as FormData).get('segment_index'))).toEqual(['0', '1', '2'])
    expect(await xAdapter.checkStatus(c, ['m1'])).toBe('pending')
    expect(await xAdapter.checkStatus(c, ['m1'])).toBe('ready')
    await expect(xAdapter.publish(c, t, ['m1'])).resolves.toEqual({ externalId: 't1', permalink: 'https://x.com/rinashop/status/t1' })
    expect(JSON.parse(String(calls.at(-2)!.body))).toEqual({ text: 'Cek https://s.id/a', media: { media_ids: ['m1'] } })
    expect(JSON.parse(String(calls.at(-1)!.body))).toEqual({ text: 'Link: https://s.id/b', reply: { in_reply_to_tweet_id: 't1' } })
  })
  it('reads captions back with t.co links expanded, and spots deleted posts', async () => {
    const { impl } = scripted([() => ({ json: {
      data: [{ id: '1', text: 'Cek https://t.co/xyz &amp; beli', entities: { urls: [{ url: 'https://t.co/xyz', expanded_url: 'https://s.id/a' }] }, public_metrics: { impression_count: 50, like_count: 3, reply_count: 1, retweet_count: 2, quote_count: 0 } }],
      errors: [{ resource_id: '2', type: 'https://api.twitter.com/2/problems/resource-not-found' }]
    } })])
    const rows = await xAdapter.fetchPostStates!(ctxFor(impl), ['1', '2'])
    expect(rows).toEqual([
      { externalId: '1', caption: 'Cek https://s.id/a & beli', permalink: 'https://x.com/i/status/1', metrics: { views: 50, likes: 3, comments: 1, reposts: 2, quotes: 0 } },
      { externalId: '2', removed: true }
    ])
  })
  it('classifies X errors', () => {
    const reset = String(Math.floor(Date.now() / 1000) + 600)
    const limited = classifyXError(new PlatformHttpError(429, { title: 'Too Many Requests' }, new Headers({ 'x-rate-limit-reset': reset }), 'x'))
    expect(limited.kind).toBe('rate_limit')
    expect(limited.retryAfter!.getTime()).toBeGreaterThan(Date.now() + 590_000)
    expect(classifyXError(new PlatformHttpError(401, {}, null, 'x')).kind).toBe('auth')
    expect(classifyXError(new PlatformHttpError(402, { title: 'CreditsDepleted' }, null, 'x')).kind).toBe('quota')
    expect(classifyXError(new PlatformHttpError(403, { detail: 'You are not allowed to create a Tweet with duplicate content.' }, null, 'x')).kind).toBe('validation')
    expect(classifyXError(new PlatformHttpError(400, { error: 'invalid_grant' }, null, 'x')).kind).toBe('auth')
  })
})

describe('YouTube adapter', () => {
  it('uses the first line as the title, at most 100 characters, without angle brackets', () => {
    expect(youtubeTitle('\n  <Racun> skincare  \nisi')).toBe('Racun skincare')
    expect([...youtubeTitle('a'.repeat(150))]).toHaveLength(100)
    expect(youtubeTitle('')).toBe('Shorts')
  })
  it('lists channels on connect (none = nothing to connect)', async () => {
    const { impl } = scripted([
      () => ({ json: { access_token: 'at', refresh_token: 'rt', expires_in: 3600 } }),
      () => ({ json: { items: [{ id: 'UC1', snippet: { title: 'Rina', customUrl: '@rina' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] } })
    ])
    const accounts = await youtubeAdapter.oauth.exchange('code', 'https://app/cb', impl)
    expect(accounts).toMatchObject([{ externalId: 'UC1', username: '@rina', refreshToken: 'rt', meta: { uploadsPlaylistId: 'UU1' } }])
    const empty = scripted([() => ({ json: { access_token: 'at' } }), () => ({ json: {} })])
    await expect(youtubeAdapter.oauth.exchange('code', 'https://app/cb', empty.impl)).resolves.toEqual([])
  })
  it('opens a resumable session and streams the video to it', async () => {
    const { impl, calls } = scripted([
      () => ({ bytes: 1000, headers: { 'content-type': 'video/mp4', 'content-length': '1000' } }),
      () => ({ status: 200, headers: { location: 'https://upload.test/session-1' } }),
      () => ({ json: { id: 'vid1' } })
    ])
    await expect(youtubeAdapter.publish(ctxFor(impl), target(), [])).resolves.toEqual({ externalId: 'vid1', permalink: 'https://www.youtube.com/shorts/vid1' })
    expect(calls[1]!.url).toContain('uploadType=resumable')
    expect(calls[1]!.headers['x-upload-content-length']).toBe('1000')
    expect(JSON.parse(String(calls[1]!.body))).toMatchObject({ snippet: { title: 'Racun skincare', description: 'Racun skincare\nCek link di bio' }, status: { privacyStatus: 'public', selfDeclaredMadeForKids: false } })
    expect(calls[2]).toMatchObject({ url: 'https://upload.test/session-1', method: 'PUT' })
  })
  it('a lost upload connection is "unknown" (reconcile), a quota error waits for the reset', async () => {
    const lost = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      if (init.method === 'PUT') throw new Error('socket hang up')
      if (String(input).startsWith('https://media.test')) return new Response(new Uint8Array(10), { headers: { 'content-length': '10' } })
      return new Response('', { headers: { location: 'https://upload.test/s' } })
    }) as typeof fetch
    const error = await youtubeAdapter.publish(ctxFor(lost), target(), []).catch(e => e)
    expect(youtubeAdapter.normalizeError(error)).toMatchObject({ kind: 'transient', code: 'UPLOAD_LOST' })
    const quota = classifyYouTubeError(new PlatformHttpError(403, { error: { code: 403, message: 'quota', errors: [{ reason: 'quotaExceeded' }] } }, null, 'x'))
    expect(quota.kind).toBe('quota')
    expect(quota.retryAfter!.getUTCHours()).toBe(8)
    expect(classifyYouTubeError(new PlatformHttpError(400, { error: 'invalid_grant' }, null, 'x')).kind).toBe('auth')
  })
})

describe('YouTube regular videos', () => {
  it('a wide or long video is a regular video, a short vertical one a Short', () => {
    expect(defaultFormat('youtube', [{ kind: 'video', width: 1080, height: 1920, durationMs: 60_000 }])).toBe('reel')
    expect(defaultFormat('youtube', [{ kind: 'video', width: 1920, height: 1080, durationMs: 60_000 }])).toBe('feed')
    expect(defaultFormat('youtube', [{ kind: 'video', width: 1080, height: 1920, durationMs: 240_000 }])).toBe('feed')
    const long = [{ kind: 'video' as const, mime: 'video/mp4', bytes: 1, durationMs: 600_000 }]
    expect(hasBlockingIssues(validateTarget(CHANNELS.youtube, { format: 'feed', caption: 'x' }, long))).toBe(false)
    expect(hasBlockingIssues(validateTarget(CHANNELS.youtube, { format: 'reel', caption: 'x' }, long))).toBe(true)
  })
  it('links a regular video by its watch page', async () => {
    const { impl } = scripted([
      () => ({ bytes: 10, headers: { 'content-length': '10' } }),
      () => ({ headers: { location: 'https://upload.test/s' } }),
      () => ({ json: { id: 'vid2' } })
    ])
    await expect(youtubeAdapter.publish(ctxFor(impl), target({ format: 'feed' }), [])).resolves.toEqual({ externalId: 'vid2', permalink: 'https://www.youtube.com/watch?v=vid2' })
  })
})

describe('LinkedIn adapter', () => {
  it('escapes little-text characters and keeps #tags as hashtags', () => {
    expect(linkedinCommentary('Diskon (50%) @toko #racun_skincare cek https://s.id/a_b')).toBe('Diskon \\(50%\\) \\@toko {hashtag|\\#|racun\\_skincare} cek https://s.id/a\\_b')
    expect(linkedinCommentary('#promo hari ini & a#b')).toBe('{hashtag|\\#|promo} hari ini & a\\#b')
  })
  it('connects with OpenID Connect and posts text as the member', async () => {
    const { impl, calls } = scripted([
      () => ({ json: { access_token: 'at', expires_in: 5_184_000, scope: 'openid,profile,w_member_social' } }),
      () => ({ json: { sub: 'abc123', name: 'Rina', picture: 'https://p/r.jpg' } })
    ])
    const [account] = await linkedinAdapter.oauth.exchange('code', 'https://app/cb', impl)
    expect(account).toMatchObject({ externalId: 'abc123', username: 'Rina', refreshToken: null, scopes: ['openid', 'profile', 'w_member_social'] })
    expect(String(calls[0]!.body)).toContain('client_secret=ls')
    const posting = scripted([() => ({ status: 201, headers: { 'x-restli-id': 'urn:li:share:7' } })])
    const c = { ...ctxFor(posting.impl), account: { ...ctxFor(posting.impl).account, externalId: 'abc123' } }
    await expect(linkedinAdapter.prepare(c, target({ format: 'text', media: [] }))).resolves.toEqual({ ready: true })
    await expect(linkedinAdapter.publish(c, target({ format: 'text', media: [], caption: 'Halo #kerja' }), [])).resolves.toEqual({ externalId: 'urn:li:share:7', permalink: 'https://www.linkedin.com/feed/update/urn:li:share:7/' })
    const call = posting.calls[0]!
    expect(call.headers['linkedin-version']).toMatch(/^\d{6}$/)
    expect(call.headers['x-restli-protocol-version']).toBe('2.0.0')
    expect(JSON.parse(String(call.body))).toMatchObject({ author: 'urn:li:person:abc123', commentary: 'Halo {hashtag|\\#|kerja}', visibility: 'PUBLIC', lifecycleState: 'PUBLISHED' })
  })
  it('uploads a video in the parts LinkedIn asks for, finalizes with their ETags, waits, then posts it', async () => {
    const { impl, calls } = scripted([
      () => ({ bytes: 10, headers: { 'content-length': '10' } }),
      () => ({ json: { value: { video: 'urn:li:video:V1', uploadToken: 'tok', uploadInstructions: [{ uploadUrl: 'https://up/2', firstByte: 6, lastByte: 9 }, { uploadUrl: 'https://up/1', firstByte: 0, lastByte: 5 }] } } }),
      () => ({ headers: { etag: 'e1' } }),
      () => ({ headers: { etag: 'e2' } }),
      () => ({ json: {} }),
      () => ({ json: { status: 'PROCESSING' } }),
      () => ({ json: { status: 'AVAILABLE' } }),
      () => ({ status: 201, headers: { 'x-restli-id': 'urn:li:ugcPost:9' } })
    ])
    const c = ctxFor(impl)
    const t = target({ format: 'feed' })
    expect(await linkedinAdapter.prepare(c, t)).toEqual({ containerIds: ['urn:li:video:V1'] })
    expect(JSON.parse(String(calls[1]!.body)).initializeUploadRequest).toMatchObject({ owner: 'urn:li:person:ext-1', fileSizeBytes: 10 })
    expect([calls[2]!.url, (calls[2]!.body as Uint8Array).length, calls[3]!.url, (calls[3]!.body as Uint8Array).length]).toEqual(['https://up/1', 6, 'https://up/2', 4])
    expect(JSON.parse(String(calls[4]!.body))).toEqual({ finalizeUploadRequest: { video: 'urn:li:video:V1', uploadToken: 'tok', uploadedPartIds: ['e1', 'e2'] } })
    expect(await linkedinAdapter.checkStatus(c, ['urn:li:video:V1'])).toBe('pending')
    expect(calls[5]!.url).toContain(encodeURIComponent('urn:li:video:V1'))
    expect(await linkedinAdapter.checkStatus(c, ['urn:li:video:V1'])).toBe('ready')
    await linkedinAdapter.publish(c, t, ['urn:li:video:V1'])
    expect(JSON.parse(String(calls[7]!.body)).content).toEqual({ media: { id: 'urn:li:video:V1' } })
  })
  it('posts several photos as a multi-image post', async () => {
    const { impl, calls } = scripted([() => ({ status: 201, headers: { 'x-restli-id': 'urn:li:share:8' } })])
    await linkedinAdapter.publish(ctxFor(impl), target({ format: 'carousel', options: { altText: 'Produk' } }), ['urn:li:image:A', 'urn:li:image:B'])
    expect(JSON.parse(String(calls[0]!.body)).content).toEqual({ multiImage: { images: [{ id: 'urn:li:image:A', altText: 'Produk' }, { id: 'urn:li:image:B', altText: 'Produk' }] } })
  })
  it('keeps a token without a refresh token until it runs out, and classifies errors', async () => {
    const live = { accessToken: 'a', refreshToken: null, tokenExpiresAt: new Date(Date.now() + 86_400_000) }
    await expect(linkedinAdapter.oauth.refresh!(live, fetch)).resolves.toEqual(live)
    await expect(linkedinAdapter.oauth.refresh!({ ...live, tokenExpiresAt: new Date(Date.now() - 1000) }, fetch)).rejects.toMatchObject({ detail: { kind: 'auth' } })
    expect(classifyLinkedInError(new PlatformHttpError(401, { code: 'EXPIRED_ACCESS_TOKEN' }, null, 'x')).kind).toBe('auth')
    expect(classifyLinkedInError(new PlatformHttpError(422, { message: 'Content is a duplicate of urn:li:share:1' }, null, 'x')).kind).toBe('validation')
    expect(classifyLinkedInError(new PlatformHttpError(429, {}, null, 'x')).kind).toBe('rate_limit')
    expect(classifyLinkedInError(new PlatformHttpError(503, null, null, 'x')).kind).toBe('transient')
  })
})
