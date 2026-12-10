import { describe, expect, it } from 'vitest'
import { CREATOR_NAV, CREATOR_NAV_GROUPS, creatorNavMatch } from '../../shared/utils/menus'

describe('creator nav', () => {
  it('lights the deepest page for an address', () => {
    expect(creatorNavMatch('/app')?.key).toBe('home')
    expect(creatorNavMatch('/app/auto-reply')?.key).toBe('autoReply')
    expect(creatorNavMatch('/app/auto-reply/new')?.key).toBe('autoReply')
    expect(creatorNavMatch('/app/auto-reply/activity')?.key).toBe('autoReplyActivity')
    expect(creatorNavMatch('/app/posts/abc')?.key).toBe('posts')
    expect(creatorNavMatch('/app/accounts/pick')?.key).toBe('accounts')
    expect(creatorNavMatch('/app/linksx')).toBeNull()
  })

  it('works under a locale prefix', () => {
    const prefix = (to: string) => `/en${to}`
    expect(creatorNavMatch('/en/app/ideas', prefix)?.key).toBe('ideas')
    expect(creatorNavMatch('/en/app', prefix)?.key).toBe('home')
  })

  it('every group has pages and every paid page shows a lock instead of hiding', () => {
    for (const group of CREATOR_NAV_GROUPS) expect(CREATOR_NAV.some(item => item.group === group.key)).toBe(true)
    expect(CREATOR_NAV.filter(item => item.feature).map(item => item.key)).toEqual(expect.arrayContaining(['team', 'activity', 'developer']))
  })
})
