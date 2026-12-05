import type { MediaKind, Platform, PostFormat } from './types'

/**
 * Smart default (docs/SCREENS.md principle 4): the creator never has to pick a format.
 * "Opsi lanjutan" can override it (e.g. Instagram Story).
 */
export function defaultFormat(platform: Platform, media: { kind: MediaKind, width?: number | null, height?: number | null, durationMs?: number | null }[]): PostFormat {
  const videos = media.filter(m => m.kind === 'video').length
  // Video-only platforms default to their video format, so a missing video reads "add a video", not "wrong format".
  if (!media.length) return platform === 'instagram' ? 'feed' : platform === 'tiktok' || platform === 'youtube' ? 'reel' : 'text'
  // YouTube: a vertical or square video up to 3 minutes is a Short; anything wider or longer is a regular video.
  if (platform === 'youtube') {
    const video = media.find(m => m.kind === 'video')
    const wide = Boolean(video?.width && video?.height && video.width > video.height)
    const long = (video?.durationMs ?? 0) > 180_000
    return video && (wide || long) ? 'feed' : 'reel'
  }
  if (media.length > 1) return 'carousel'
  if (videos === 1) return platform === 'threads' || platform === 'x' || platform === 'linkedin' ? 'feed' : 'reel'
  return 'feed'
}

export const FORMAT_LABEL_KEYS: Record<PostFormat, string> = {
  feed: 'format.feed',
  carousel: 'format.carousel',
  reel: 'format.reel',
  story: 'format.story',
  text: 'format.text'
}
