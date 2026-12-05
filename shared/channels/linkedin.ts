import type { ChannelCapabilities } from './types'

const MB = 1024 * 1024

/**
 * LinkedIn Posts API, posting as the member ("Share on LinkedIn", `w_member_social`), docs/PLATFORM-CONSTRAINTS.md.
 * Text, one photo or video, or 2–20 photos. Links in the text are clickable. LinkedIn gives standard apps no way to
 * read posts back, so there is no reconcile by caption and no post numbers.
 */
export const linkedin: ChannelCapabilities = {
  platform: 'linkedin',
  formats: ['text', 'feed', 'carousel'],
  maxChars: 3000,
  previewCaptionCutoff: 210,
  linkMode: 'clickable',
  media: {
    text: { kinds: [], minItems: 0, maxItems: 0 },
    feed: {
      kinds: ['image', 'video'], minItems: 1, maxItems: 1,
      image: { mimes: ['image/jpeg', 'image/png'], maxBytes: 10 * MB },
      video: { codecs: ['h264'], minSec: 3, maxSec: 900, maxBytes: 1024 * MB, maxWidth: 4096 }
    },
    carousel: { kinds: ['image'], minItems: 2, maxItems: 20, image: { mimes: ['image/jpeg', 'image/png'], maxBytes: 10 * MB } }
  },
  requiresPublicMediaUrl: false,
  asyncContainer: true,
  supportsFirstComment: false,
  supportsCommentAutomation: false,
  available: true
}
