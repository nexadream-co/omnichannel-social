import type { Platform, PostFormat } from '#shared/channels/types'

/** A post format in the platform's own words: TikTok "Video" / "Foto slide", YouTube "Shorts", otherwise `format.*`. */
export function useFormatLabel() {
  const { t, te } = useI18n()
  return (platform: Platform, format: PostFormat) => te(`formatOn.${platform}.${format}`) ? t(`formatOn.${platform}.${format}`) : t(`format.${format}`)
}
