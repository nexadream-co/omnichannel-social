import type { ChannelCapabilities } from './types'

const MB = 1024 * 1024

/**
 * TikTok Content Posting API, Direct Post (docs/PLATFORM-CONSTRAINTS.md). Videos and photo posts only, no text posts.
 * Links in captions are not clickable. Until TikTok audits the app, posts go out as "Hanya saya" (SELF_ONLY).
 */
export const tiktok: ChannelCapabilities = {
  platform: 'tiktok',
  formats: ['reel', 'feed', 'carousel'],
  maxChars: 2200,
  previewCaptionCutoff: 80,
  linkMode: 'plain',
  media: {
    reel: { kinds: ['video'], minItems: 1, maxItems: 1, video: { codecs: ['h264', 'hevc'], minSec: 3, maxSec: 600, maxBytes: 1024 * MB, maxWidth: 4096 } },
    feed: { kinds: ['image'], minItems: 1, maxItems: 1, image: { mimes: ['image/jpeg', 'image/webp'], maxBytes: 20 * MB } },
    carousel: { kinds: ['image'], minItems: 2, maxItems: 35, image: { mimes: ['image/jpeg', 'image/webp'], maxBytes: 20 * MB } }
  },
  requiresPublicMediaUrl: true,
  asyncContainer: false,
  dailyPublishLimit: 15,
  supportsFirstComment: false,
  supportsCommentAutomation: false,
  available: true
}
