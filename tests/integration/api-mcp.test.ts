import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { authenticateApiKey, createApiKey, listApiKeys, revokeApiKey } from '../../server/core/api/keys'
import { handleMcpBody } from '../../server/core/api/mcp'
import { findOperation } from '../../server/core/api/operations'
import type { WorkspaceContext } from '../../server/core/context'
import { closeDb, getDb } from '../../server/core/db/client'
import { workspaceApiKeys, plans, subscriptions, users, workspaceMembers } from '../../server/core/db/schema'
import { invalidateEntitlements } from '../../server/core/entitlements'
import { provisionWorkspace } from '../../server/core/registration'
import { SEED_PLANS } from '../../shared/utils/plans'
import { testContext, truncate } from './helpers'

let ctx: WorkspaceContext

async function plan(slug: 'gratis' | 'kreator') {
  await getDb().update(subscriptions).set({ planId: `plan-${slug}`, status: slug === 'gratis' ? 'downgraded' : 'active' }).where(eq(subscriptions.workspaceId, ctx.workspaceId))
  await invalidateEntitlements(ctx.workspaceId)
}

beforeAll(async () => {
  for (const p of SEED_PLANS) await getDb().insert(plans).values({ id: `plan-${p.slug}`, ...p }).onConflictDoUpdate({ target: plans.id, set: { features: p.features } })
})
beforeEach(async () => {
  await truncate('workspace_api_keys', 'links', 'short_links', 'jobs', 'rate_limit_buckets', 'trial_claims', 'subscription_events', 'subscriptions', 'workspace_members', 'workspaces', 'users', 'audit_logs')
  const base = testContext()
  const [user] = await getDb().insert(users).values({ name: 'Rina', email: 'rina@x.id' }).returning({ id: users.id })
  const { workspaceId } = await provisionWorkspace(base, user!.id, { name: 'Rina', email: 'rina@x.id' })
  ctx = { ...base, workspaceId, userId: user!.id, role: 'owner', impersonatorId: null }
  await plan('kreator')
})
afterAll(closeDb)

describe('API keys', () => {
  it('shows the key once, stores only its hash, and authenticates as the member', async () => {
    const { key, item } = await createApiKey(ctx, { name: 'Zapier' })
    expect(key).toMatch(/^sz_/)
    expect(item.hint).toBe(`sz_…${key.slice(-4)}`)
    const [row] = await getDb().select().from(workspaceApiKeys)
    expect(row!.keyHash).not.toContain(key)
    expect((await listApiKeys(ctx)).items).toHaveLength(1)
    const apiCtx = await authenticateApiKey(testContext(), `Bearer ${key}`)
    expect(apiCtx).toMatchObject({ workspaceId: ctx.workspaceId, userId: ctx.userId, role: 'owner' })
  })

  it('refuses unknown, revoked and orphaned keys with 401', async () => {
    const { key, item } = await createApiKey(ctx, { name: 'A' })
    await expect(authenticateApiKey(testContext(), 'Bearer sz_nope')).rejects.toMatchObject({ statusCode: 401 })
    await expect(authenticateApiKey(testContext(), undefined)).rejects.toMatchObject({ statusCode: 401 })
    await revokeApiKey(ctx, item.id)
    await expect(authenticateApiKey(testContext(), `Bearer ${key}`)).rejects.toMatchObject({ statusCode: 401 })
    const second = await createApiKey(ctx, { name: 'B' })
    await getDb().update(workspaceMembers).set({ isActive: false }).where(eq(workspaceMembers.userId, ctx.userId!))
    await expect(authenticateApiKey(testContext(), `Bearer ${second.key}`)).rejects.toMatchObject({ statusCode: 401 })
  })

  it('is owner-only (403) and a paid feature (402), also for a key made before a downgrade', async () => {
    await expect(createApiKey({ ...ctx, role: 'editor' }, { name: 'X' })).rejects.toMatchObject({ statusCode: 403 })
    const { key } = await createApiKey(ctx, { name: 'X' })
    await plan('gratis')
    await expect(createApiKey(ctx, { name: 'Y' })).rejects.toMatchObject({ statusCode: 402, data: { feature: 'apiAccess' } })
    await expect(authenticateApiKey(testContext(), `Bearer ${key}`)).rejects.toMatchObject({ statusCode: 402 })
  })
})

describe('MCP', () => {
  it('initializes, lists tools with JSON schemas and answers notifications with nothing', async () => {
    const init = await handleMcpBody(ctx, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })
    expect(init).toMatchObject({ id: 1, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'socialz' } } })
    expect(await handleMcpBody(ctx, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
    const list = await handleMcpBody(ctx, { jsonrpc: '2.0', id: 2, method: 'tools/list' }) as { result: { tools: { name: string, inputSchema: { type: string } }[] } }
    const names = list.result.tools.map(t => t.name)
    expect(names).toEqual(expect.arrayContaining(['list_accounts', 'create_post', 'create_product_link', 'create_media_upload']))
    expect(list.result.tools.every(t => t.inputSchema.type === 'object')).toBe(true)
  })

  it('runs a tool on the workspace and turns app errors into tool errors', async () => {
    const created = await handleMcpBody(ctx, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_product_link', arguments: { destinationUrl: 'https://s.shopee.co.id/abc', title: 'Serum', showInBio: false } } }) as { result: { structuredContent: { shortUrl: string }, isError?: boolean } }
    expect(created.result.isError).toBeUndefined()
    expect(created.result.structuredContent.shortUrl).toBeTruthy()
    const listed = await findOperation('list_product_links')!.run(ctx, { page: 1, limit: 20 }) as { items: unknown[] }
    expect(listed.items).toHaveLength(1)
    const bad = await handleMcpBody(ctx, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'create_post', arguments: { targets: [], mode: 'draft' } } }) as { result: { isError: boolean } }
    expect(bad.result.isError).toBe(true)
    const missing = await handleMcpBody(ctx, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_post', arguments: { postId: 'nope' } } }) as { result: { isError: boolean, content: { text: string }[] } }
    expect(missing.result.isError).toBe(true)
    expect(await handleMcpBody(ctx, { jsonrpc: '2.0', id: 6, method: 'nope' })).toMatchObject({ error: { code: -32601 } })
    expect(await handleMcpBody(ctx, { id: 7 })).toMatchObject({ error: { code: -32600 } })
  })

  it('keeps the member role: a viewer key can read but not write', async () => {
    const viewer = { ...ctx, role: 'viewer' as const }
    const res = await handleMcpBody(viewer, { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'create_product_link', arguments: { destinationUrl: 'https://s.shopee.co.id/x' } } }) as { result: { isError: boolean } }
    expect(res.result.isError).toBe(true)
    const read = await handleMcpBody(viewer, { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'list_accounts', arguments: {} } }) as { result: { isError?: boolean } }
    expect(read.result.isError).toBeUndefined()
  })
})
