import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { WorkspaceContext } from '../../server/core/context'
import { closeDb, getDb } from '../../server/core/db/client'
import { links, plans, subscriptions, users } from '../../server/core/db/schema'
import { invalidateEntitlements } from '../../server/core/entitlements'
import { exportLinksCsv, importLinksCsv } from '../../server/core/links/csv'
import { createLink } from '../../server/core/links/service'
import { provisionWorkspace } from '../../server/core/registration'
import { parseCsv } from '../../shared/utils/csv'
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
  await truncate('link_clicks', 'bio_items', 'bio_categories', 'bio_pages', 'short_links', 'links', 'jobs', 'rate_limit_buckets', 'trial_claims', 'subscription_events', 'subscriptions', 'workspace_members', 'workspaces', 'users', 'audit_logs', 'app_settings')
  const base = testContext()
  const [user] = await getDb().insert(users).values({ name: 'Rina', email: 'rina@x.id' }).returning({ id: users.id })
  const { workspaceId } = await provisionWorkspace(base, user!.id, { name: 'Rina', email: 'rina@x.id' })
  ctx = { ...base, workspaceId, userId: user!.id, role: 'owner', impersonatorId: null }
})
afterAll(closeDb)

describe('Link Produk CSV', () => {
  it('is a paid feature (402 on Gratis)', async () => {
    await plan('gratis')
    await expect(exportLinksCsv(ctx)).rejects.toMatchObject({ statusCode: 402, data: { feature: 'csvImportExport' } })
    await expect(importLinksCsv(ctx, { csv: 'Link produk\nhttps://s.shopee.co.id/a', showInBio: false })).rejects.toMatchObject({ statusCode: 402 })
  })

  it('imports by header in any order (semicolons too), skips duplicates and bad rows with their row number', async () => {
    await plan('kreator')
    await createLink(ctx, { destinationUrl: 'https://s.shopee.co.id/sudah-ada', showInBio: false })
    const csv = [
      'Harga;Nama produk;Link produk;Tag',
      'Rp 129.000;Serum Niacinamide;https://s.shopee.co.id/serum;skincare, wajah',
      '65000;Tumbler;https://s.shopee.co.id/sudah-ada;',
      ';Tanpa link;;',
      ';Http saja;http://s.shopee.co.id/x;',
      '"49.000,00";"Kaos ""Oversize""";https://www.tokopedia.com/kaos;'
    ].join('\r\n')
    const result = await importLinksCsv(ctx, { csv, showInBio: false })
    expect(result).toMatchObject({ created: 2, duplicates: 1 })
    expect(result.skipped.map(s => s.row)).toEqual([4, 5])
    const rows = await getDb().select().from(links).where(eq(links.workspaceId, ctx.workspaceId))
    const serum = rows.find(r => r.destinationUrl.endsWith('/serum'))!
    expect(serum).toMatchObject({ title: 'Serum Niacinamide', priceIdr: 129000, tags: ['skincare', 'wajah'], merchant: 'shopee' })
    expect(rows.find(r => r.destinationUrl.endsWith('/kaos'))).toMatchObject({ title: 'Kaos "Oversize"', priceIdr: 49000 })
  })

  it('reads a file without a header as link, name, price, tags', async () => {
    await plan('kreator')
    const result = await importLinksCsv(ctx, { csv: 'https://s.shopee.co.id/a,Produk A,10000\nhttps://s.shopee.co.id/b', showInBio: false })
    expect(result.created).toBe(2)
  })

  it('exports every link with its short link, in a spreadsheet-safe CSV', async () => {
    await plan('kreator')
    await createLink(ctx, { destinationUrl: 'https://s.shopee.co.id/a', title: '=HYPERLINK("x")', priceIdr: 15000, showInBio: false })
    const table = parseCsv(await exportLinksCsv(ctx))
    expect(table[0]![0]).toBe('Nama produk')
    expect(table[1]![0]).toBe('\'=HYPERLINK("x")')
    expect(table[1]![1]).toBe('https://s.shopee.co.id/a')
    expect(table[1]![2]).toMatch(/\/[0-9A-Za-z]{6}$/)
    expect(table[1]![4]).toBe('15000')
  })
})
