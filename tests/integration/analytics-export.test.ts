import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DAILY_HEADERS, exportAnalyticsCsv, PRODUCT_HEADERS, windowDays } from '../../server/core/analytics/export'
import type { WorkspaceContext } from '../../server/core/context'
import { closeDb, getDb } from '../../server/core/db/client'
import { plans, shortLinks, subscriptions, users } from '../../server/core/db/schema'
import { invalidateEntitlements } from '../../server/core/entitlements'
import { createLink } from '../../server/core/links/service'
import { recordClick } from '../../server/core/links/clicks'
import { provisionWorkspace } from '../../server/core/registration'
import { parseCsv } from '../../shared/utils/csv'
import { SEED_PLANS } from '../../shared/utils/plans'
import { testContext, truncate } from './helpers'

let ctx: WorkspaceContext

async function plan(slug: 'gratis' | 'kreator') {
  await getDb().update(subscriptions).set({ planId: `plan-${slug}`, status: slug === 'gratis' ? 'downgraded' : 'active' }).where(eq(subscriptions.workspaceId, ctx.workspaceId))
  await invalidateEntitlements(ctx.workspaceId)
}
const click = (shortLinkId: string, n: number) => Promise.all(Array.from({ length: n }, () => recordClick(getDb(), {
  shortLinkId, workspaceId: ctx.workspaceId, ip: null, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Instagram 300.0', method: 'GET', purpose: null, referrer: null, country: 'ID', region: null, city: null
})))

beforeAll(async () => {
  for (const p of SEED_PLANS) await getDb().insert(plans).values({ id: `plan-${p.slug}`, ...p }).onConflictDoUpdate({ target: plans.id, set: { features: p.features } })
})
beforeEach(async () => {
  await truncate('link_clicks', 'bio_items', 'bio_categories', 'bio_pages', 'short_links', 'links', 'jobs', 'rate_limit_buckets', 'trial_claims', 'subscription_events', 'subscriptions', 'workspace_members', 'workspaces', 'users', 'audit_logs', 'app_settings')
  const base = testContext()
  const [user] = await getDb().insert(users).values({ name: 'Rina', email: 'rina@x.id' }).returning({ id: users.id })
  const { workspaceId } = await provisionWorkspace(base, user!.id, { name: 'Rina', email: 'rina@x.id' })
  ctx = { ...base, workspaceId, userId: user!.id, role: 'owner', impersonatorId: null }
})
afterAll(closeDb)

describe('Statistik CSV', () => {
  it('lists the window days oldest first', () => {
    expect(windowDays('2026-03-02', 3)).toEqual(['2026-02-28', '2026-03-01', '2026-03-02'])
  })

  it('is a paid feature (402 on Gratis)', async () => {
    await plan('gratis')
    await expect(exportAnalyticsCsv(ctx, { days: 7, kind: 'daily' })).rejects.toMatchObject({ statusCode: 402, data: { feature: 'analyticsExport' } })
  })

  it('exports one row per day with zeros, and one row per product split by source', async () => {
    await plan('kreator')
    const { link } = await createLink(ctx, { destinationUrl: 'https://s.shopee.co.id/serum', title: 'Serum', showInBio: false })
    const [vault] = await getDb().select().from(shortLinks).where(and(eq(shortLinks.linkId, link.id), eq(shortLinks.source, 'vault')))
    const [bio] = await getDb().insert(shortLinks).values({ workspaceId: ctx.workspaceId, slug: 'bio1', domain: 'x', linkId: link.id, source: 'bio' }).returning()
    await click(vault!.id, 2)
    await click(bio!.id, 3)

    const daily = parseCsv((await exportAnalyticsCsv(ctx, { days: 7, kind: 'daily' })).csv)
    expect(daily[0]).toEqual([...DAILY_HEADERS])
    expect(daily).toHaveLength(8)
    const today = daily.at(-1)!
    expect([today[1], ...today.slice(3, 7)].map(Number)).toEqual([5, 0, 3, 0, 2])
    expect(daily.slice(1, -1).every(row => row[1] === '0')).toBe(true)

    const { csv, filename } = await exportAnalyticsCsv(ctx, { days: 30, kind: 'products' })
    expect(filename).toMatch(/^statistik-produk-30hari-\d{4}-\d{2}-\d{2}\.csv$/)
    const products = parseCsv(csv)
    expect(products[0]).toEqual([...PRODUCT_HEADERS])
    expect(products[1]![0]).toBe('Serum')
    expect(products[1]![2]).toContain(vault!.slug)
    expect([products[1]![3], ...products[1]!.slice(5)].map(Number)).toEqual([5, 0, 3, 0, 2])
  })
})
