import { describe, expect, it } from 'vitest'
import { patternCaptions } from '../../server/core/captions'
import { startToken } from '../../server/core/services/telegram'
import { pickBestTime } from '../../shared/utils/best-time'
import { extractProductUrl, milestoneFor } from '../../shared/utils/links'
import { nextOccurrence } from '../../app/utils/schedule'

describe('milestoneFor', () => {
  it('returns the highest milestone reached', () => {
    expect(milestoneFor(0)).toBe(0)
    expect(milestoneFor(9)).toBe(0)
    expect(milestoneFor(10)).toBe(10)
    expect(milestoneFor(499)).toBe(100)
    expect(milestoneFor(25_000)).toBe(10_000)
  })
})

describe('extractProductUrl', () => {
  it('takes the shop link out of shared text', () => {
    expect(extractProductUrl('Cek ini! Serum keren https://shope.ee/abc123. Murah banget')).toBe('https://shope.ee/abc123')
    expect(extractProductUrl('  https://www.tokopedia.com/toko/produk  ')).toBe('https://www.tokopedia.com/toko/produk')
    expect(extractProductUrl('tidak ada link')).toBeNull()
  })
})

describe('pickBestTime', () => {
  const rows = (hour: number, views: number, n: number) => Array.from({ length: n }, () => ({ hour, views }))

  it('needs enough posts', () => {
    expect(pickBestTime(rows(19, 500, 9))).toBeNull()
  })

  it('picks the window with the highest median views and reports the lift', () => {
    const best = pickBestTime([...rows(19, 900, 4), ...rows(12, 300, 4), ...rows(8, 200, 4)])
    expect(best).toMatchObject({ time: '18:00', posts: 4, sample: 12 })
    expect(best!.lift).toBeGreaterThan(1.5)
  })

  it('is not swayed by one viral post', () => {
    const best = pickBestTime([...rows(19, 500, 5), { hour: 12, views: 50_000 }, ...rows(12, 100, 3), ...rows(9, 100, 3)])
    expect(best?.time).toBe('18:00')
  })

  it('suggests nothing when no window clearly wins, and never a night window', () => {
    expect(pickBestTime([...rows(10, 300, 5), ...rows(19, 310, 5)])).toBeNull()
    expect(pickBestTime([...rows(2, 5000, 5), ...rows(19, 100, 5)])).toBeNull()
  })
})

describe('nextOccurrence', () => {
  const now = new Date('2026-12-06T10:00:00Z') // 17:00 in Jakarta
  it('uses today when there is time, else tomorrow', () => {
    expect(nextOccurrence('19:00', 'Asia/Jakarta', now)).toEqual({ date: '2026-12-06', time: '19:00' })
    expect(nextOccurrence('17:20', 'Asia/Jakarta', now)).toEqual({ date: '2026-12-07', time: '17:20' })
  })
})

describe('patternCaptions', () => {
  it('writes three captions with the link and price only when known', () => {
    const withLink = patternCaptions({ product: 'Serum Vitamin C', price: 'Rp89.000', merchant: 'Shopee', link: 'https://s.id/x', platform: null, tone: 'santai', notes: null })
    expect(withLink).toHaveLength(3)
    for (const caption of withLink) {
      expect(caption).toContain('Serum Vitamin C')
      expect(caption).toContain('https://s.id/x')
      expect(caption).toMatch(/#\w+/)
    }
    const bare = patternCaptions({ product: 'Tas', price: null, merchant: null, link: null, platform: null, tone: 'santai', notes: null })
    expect(bare.join('\n')).not.toContain('Harganya')
    expect(bare[0]).toContain('bio')
  })
})

describe('Telegram startToken', () => {
  const update = (text: string) => ({ update_id: 1, message: { text, chat: { id: 5, type: 'private' } } })
  it('reads the one-time token from /start', () => {
    expect(startToken(update('/start abcdefghijklmnopqrstuvwx'))).toBe('abcdefghijklmnopqrstuvwx')
    expect(startToken(update('/start'))).toBeNull()
    expect(startToken(update('/start short'))).toBeNull()
    expect(startToken(update('halo'))).toBeNull()
  })
})
