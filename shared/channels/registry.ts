import { facebook } from './facebook'
import { instagram } from './instagram'
import { linkedin } from './linkedin'
import { threads } from './threads'
import { tiktok } from './tiktok'
import type { ChannelCapabilities, Platform } from './types'
import { x } from './x'
import { youtube } from './youtube'

export const CHANNELS: Record<Platform, ChannelCapabilities> = {
  instagram,
  threads,
  facebook,
  tiktok,
  youtube,
  x,
  linkedin
}

export const AVAILABLE_PLATFORMS = (Object.keys(CHANNELS) as Platform[]).filter(p => CHANNELS[p].available)

export const PLATFORM_META: Record<Platform, { name: string, icon: string, color: string }> = {
  instagram: { name: 'Instagram', icon: 'i-simple-icons-instagram', color: '#E1306C' },
  threads: { name: 'Threads', icon: 'i-simple-icons-threads', color: '#000000' },
  facebook: { name: 'Facebook', icon: 'i-simple-icons-facebook', color: '#1877F2' },
  tiktok: { name: 'TikTok', icon: 'i-simple-icons-tiktok', color: '#000000' },
  youtube: { name: 'YouTube', icon: 'i-simple-icons-youtube', color: '#FF0000' },
  x: { name: 'X', icon: 'i-simple-icons-x', color: '#000000' },
  linkedin: { name: 'LinkedIn', icon: 'i-simple-icons-linkedin', color: '#0A66C2' }
}

export function isPlatform(value: string): value is Platform {
  return value in CHANNELS
}
