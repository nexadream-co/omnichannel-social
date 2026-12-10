/**
 * Provider keys the back office stores in app_settings (encrypted when secret) instead of the server's env
 * (admin → Integrasi). A value saved here wins; an empty one falls back to the env variable of the same field, so
 * existing deployments keep working. Each field names its env variable; the server overlays them (server/core/credentials.ts).
 */
export interface CredentialField {
  /** app_settings key. */
  key: string
  /** The env variable this value overrides. */
  env: string
  label: string
  secret: boolean
  hint?: string
}

export type CredentialProviderId = 'google' | 'facebookLogin' | 'turnstile' | 'meta' | 'instagram' | 'threads' | 'tiktok' | 'x' | 'youtube' | 'linkedin'

export interface CredentialProvider {
  id: CredentialProviderId
  section: 'login' | 'security' | 'channels'
  label: string
  icon: string
  description: string
  /** Addresses to register in the provider's console, relative to the site URL. */
  callbacks: string[]
  /** Where the keys are made. */
  consoleUrl: string
  fields: CredentialField[]
}

const id = (provider: string, field: string) => `credentials.${provider}.${field}`

export const CREDENTIAL_PROVIDERS: CredentialProvider[] = [
  {
    id: 'google', section: 'login', label: 'Masuk dengan Google', icon: 'i-simple-icons-google',
    description: 'Tombol "Lanjutkan dengan Google" di halaman masuk dan daftar kreator.',
    callbacks: ['/api/app/auth/callback/google'], consoleUrl: 'https://console.cloud.google.com/apis/credentials',
    fields: [
      { key: id('google', 'clientId'), env: 'GOOGLE_CLIENT_ID', label: 'Client ID', secret: false },
      { key: id('google', 'clientSecret'), env: 'GOOGLE_CLIENT_SECRET', label: 'Client secret', secret: true }
    ]
  },
  {
    id: 'facebookLogin', section: 'login', label: 'Masuk dengan Facebook', icon: 'i-simple-icons-facebook',
    description: 'Tombol "Lanjutkan dengan Facebook" di halaman masuk dan daftar kreator. Butuh izin email di aplikasi Meta.',
    callbacks: ['/api/app/auth/callback/facebook'], consoleUrl: 'https://developers.facebook.com/apps',
    fields: [
      { key: id('facebookLogin', 'appId'), env: 'FACEBOOK_LOGIN_APP_ID', label: 'App ID', secret: false, hint: 'Boleh aplikasi Meta yang sama dengan Facebook Page, asal produk "Facebook Login" ditambahkan.' },
      { key: id('facebookLogin', 'appSecret'), env: 'FACEBOOK_LOGIN_APP_SECRET', label: 'App secret', secret: true }
    ]
  },
  {
    id: 'turnstile', section: 'security', label: 'Cloudflare Turnstile', icon: 'i-simple-icons-cloudflare',
    description: 'Pemeriksaan "kamu manusia?" di masuk, daftar, lupa sandi dan formulir kontak (kreator dan admin). Kosong = tidak ada pemeriksaan.',
    callbacks: [], consoleUrl: 'https://dash.cloudflare.com/?to=/:account/turnstile',
    fields: [
      { key: id('turnstile', 'siteKey'), env: 'TURNSTILE_SITE_KEY', label: 'Site key', secret: false },
      { key: id('turnstile', 'secretKey'), env: 'TURNSTILE_SECRET_KEY', label: 'Secret key', secret: true }
    ]
  },
  {
    id: 'meta', section: 'channels', label: 'Facebook Page (Meta)', icon: 'i-simple-icons-facebook',
    description: 'Menghubungkan Facebook Page, plus token verifikasi webhook Meta untuk Balas Otomatis.',
    callbacks: ['/api/app/channels/facebook/callback', '/api/webhooks/meta'], consoleUrl: 'https://developers.facebook.com/apps',
    fields: [
      { key: id('meta', 'appId'), env: 'META_APP_ID', label: 'App ID', secret: false },
      { key: id('meta', 'appSecret'), env: 'META_APP_SECRET', label: 'App secret', secret: true },
      { key: id('meta', 'webhookVerifyToken'), env: 'META_WEBHOOK_VERIFY_TOKEN', label: 'Token verifikasi webhook', secret: true, hint: 'Teks bebas; isi yang sama di pengaturan Webhooks aplikasi Meta.' }
    ]
  },
  {
    id: 'instagram', section: 'channels', label: 'Instagram', icon: 'i-simple-icons-instagram',
    description: 'Instagram API with Instagram Login: posting, komentar dan DM Balas Otomatis.',
    callbacks: ['/api/app/channels/instagram/callback'], consoleUrl: 'https://developers.facebook.com/apps',
    fields: [
      { key: id('instagram', 'appId'), env: 'INSTAGRAM_APP_ID', label: 'Instagram app ID', secret: false },
      { key: id('instagram', 'appSecret'), env: 'INSTAGRAM_APP_SECRET', label: 'Instagram app secret', secret: true }
    ]
  },
  {
    id: 'threads', section: 'channels', label: 'Threads', icon: 'i-simple-icons-threads',
    description: 'Threads API: posting dan balasan.',
    callbacks: ['/api/app/channels/threads/callback'], consoleUrl: 'https://developers.facebook.com/apps',
    fields: [
      { key: id('threads', 'appId'), env: 'THREADS_APP_ID', label: 'Threads app ID', secret: false },
      { key: id('threads', 'appSecret'), env: 'THREADS_APP_SECRET', label: 'Threads app secret', secret: true }
    ]
  },
  {
    id: 'tiktok', section: 'channels', label: 'TikTok', icon: 'i-simple-icons-tiktok',
    description: 'Content Posting API (Direct Post). Domain media harus diverifikasi di portal TikTok.',
    callbacks: ['/api/app/channels/tiktok/callback'], consoleUrl: 'https://developers.tiktok.com/apps',
    fields: [
      { key: id('tiktok', 'clientKey'), env: 'TIKTOK_CLIENT_KEY', label: 'Client key', secret: false },
      { key: id('tiktok', 'clientSecret'), env: 'TIKTOK_CLIENT_SECRET', label: 'Client secret', secret: true }
    ]
  },
  {
    id: 'x', section: 'channels', label: 'X', icon: 'i-simple-icons-x',
    description: 'X API v2 dengan OAuth 2.0 (PKCE). Butuh kredit X API untuk memposting.',
    callbacks: ['/api/app/channels/x/callback'], consoleUrl: 'https://developer.x.com/en/portal/dashboard',
    fields: [
      { key: id('x', 'clientId'), env: 'X_CLIENT_ID', label: 'Client ID', secret: false },
      { key: id('x', 'clientSecret'), env: 'X_CLIENT_SECRET', label: 'Client secret', secret: true }
    ]
  },
  {
    id: 'youtube', section: 'channels', label: 'YouTube', icon: 'i-simple-icons-youtube',
    description: 'YouTube Data API: Shorts dan video biasa. Klien OAuth Google tersendiri (scope YouTube perlu verifikasi Google).',
    callbacks: ['/api/app/channels/youtube/callback'], consoleUrl: 'https://console.cloud.google.com/apis/credentials',
    fields: [
      { key: id('youtube', 'clientId'), env: 'YOUTUBE_CLIENT_ID', label: 'Client ID', secret: false },
      { key: id('youtube', 'clientSecret'), env: 'YOUTUBE_CLIENT_SECRET', label: 'Client secret', secret: true }
    ]
  },
  {
    id: 'linkedin', section: 'channels', label: 'LinkedIn', icon: 'i-simple-icons-linkedin',
    description: 'Posting ke profil LinkedIn kreator (Share on LinkedIn + Sign In with LinkedIn).',
    callbacks: ['/api/app/channels/linkedin/callback'], consoleUrl: 'https://www.linkedin.com/developers/apps',
    fields: [
      { key: id('linkedin', 'clientId'), env: 'LINKEDIN_CLIENT_ID', label: 'Client ID', secret: false },
      { key: id('linkedin', 'clientSecret'), env: 'LINKEDIN_CLIENT_SECRET', label: 'Client secret', secret: true }
    ]
  }
]

export const CREDENTIAL_FIELDS: CredentialField[] = CREDENTIAL_PROVIDERS.flatMap(p => p.fields)
