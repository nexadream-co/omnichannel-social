import type { MediaKind, Platform, PostFormat } from './types'

/**
 * Smart default (docs/SCREENS.md principle 4): the creator never has to pick a format.
 * "Opsi lanjutan" can override it (e.g. Instagram Story).
 */
export function defaultFormat(platform: Platform, media: { kind: MediaKind }[]): PostFormat {
  const videos = media.filter(m => m.kind === 'video').length
  // Video-only platforms default to their video format, so a missing video reads "add a video", not "wrong format".
  if (!media.length) return platform === 'instagram' ? 'feed' : platform === 'tiktok' || platform === 'youtube' ? 'reel' : 'text'
  if (platform === 'youtube') return 'reel'
  if (media.length > 1) return 'carousel'
  if (videos === 1) return platform === 'threads' || platform === 'x' ? 'feed' : 'reel'
  return 'feed'
}

export const FORMAT_LABEL_KEYS: Record<PostFormat, string> = {
  feed: 'format.feed',
  carousel: 'format.carousel',
  reel: 'format.reel',
  story: 'format.story',
  text: 'format.text'
}
