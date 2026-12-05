import type { ChannelCapabilities } from './types'

const MB = 1024 * 1024

/**
 * YouTube through the Data API (videos.insert): Shorts ('reel', vertical or square, up to 3 minutes; YouTube makes
 * them Shorts by itself) and regular videos ('feed', up to 15 minutes, the limit for channels that are not verified).
 * The title is the caption's first line (max 100 characters), the description the whole caption.
 * Uploads share one daily quota per Google Cloud project (docs/PLATFORM-CONSTRAINTS.md).
 */
export const youtube: ChannelCapabilities = {
  platform: 'youtube',
  formats: ['reel', 'feed'],
  maxChars: 5000,
  previewCaptionCutoff: 100,
  linkMode: 'clickable',
  media: {
    reel: { kinds: ['video'], minItems: 1, maxItems: 1, video: { codecs: ['h264', 'hevc'], minSec: 1, maxSec: 180, maxBytes: 1024 * MB, maxWidth: 4096 } },
    feed: { kinds: ['video'], minItems: 1, maxItems: 1, video: { codecs: ['h264', 'hevc'], minSec: 1, maxSec: 900, maxBytes: 2048 * MB, maxWidth: 4096 } }
  },
  requiresPublicMediaUrl: true,
  asyncContainer: false,
  supportsFirstComment: false,
  supportsCommentAutomation: false,
  available: true
}
