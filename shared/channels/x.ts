import type { ChannelCapabilities } from './types'

const MB = 1024 * 1024

/**
 * X API v2 (pay-per-use). 280 weighted characters for standard accounts: every link counts as 23 and emoji as 2
 * (`countXChars`). Up to 4 photos, or one video. Media is uploaded by us (chunked), so no public URL is needed.
 */
export const x: ChannelCapabilities = {
  platform: 'x',
  formats: ['text', 'feed', 'carousel'],
  maxChars: 280,
  charCounting: 'x',
  linkMode: 'clickable',
  media: {
    text: { kinds: [], minItems: 0, maxItems: 0 },
    feed: {
      kinds: ['image', 'video'], minItems: 1, maxItems: 1,
      image: { mimes: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 5 * MB },
      video: { codecs: ['h264'], minSec: 1, maxSec: 140, maxBytes: 512 * MB, maxWidth: 1920 }
    },
    carousel: { kinds: ['image'], minItems: 2, maxItems: 4, image: { mimes: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 5 * MB } }
  },
  requiresPublicMediaUrl: false,
  asyncContainer: true,
  supportsFirstComment: true,
  supportsCommentAutomation: false,
  available: true
}
