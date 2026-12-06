import pkg from './package.json' with { type: 'json' }

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Frame-Options': 'DENY'
}

export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@nuxt/eslint', '@nuxtjs/i18n'],
  ssr: true,
  devtools: { enabled: true },
  app: {
    // Quick fade between pages. No experimental.viewTransition: it wraps every navigation and fights this.
    pageTransition: { name: 'page', mode: 'out-in' },
    head: {
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
        // Add to home screen (no service worker: no offline mode and no push, see CLAUDE.md scope).
        { rel: 'manifest', href: '/manifest.webmanifest' }
      ],
      meta: [
        { name: 'theme-color', content: '#e6114f' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-title', content: 'Socialz' }
      ]
    }
  },
  css: ['~/assets/css/main.css'],
  colorMode: { preference: 'system', fallback: 'light' },
  // /app and /admin are SPA routes: this shows before the app has loaded (public pages are server-rendered).
  spaLoadingTemplate: 'spa-loading-template.html',
  runtimeConfig: {
    // Server-only values are read from process.env by server/core/env.ts (zod-validated).
    public: {
      siteUrl: process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000',
      shortUrl: process.env.NUXT_PUBLIC_SHORT_URL || 'http://localhost:3000',
      appEnv: process.env.NUXT_PUBLIC_APP_ENV || 'development',
      appVersion: pkg.version,
      googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID),
      // Cloudflare Turnstile site key (public). Empty: no human check widget (TURNSTILE_SECRET_KEY must be empty too).
      turnstileSiteKey: process.env.NUXT_PUBLIC_TURNSTILE_SITE_KEY || ''
    }
  },
  routeRules: {
    '/**': { headers: securityHeaders },
    // Consoles and payment pages are never search results (robots.txt keeps crawlers out; this covers shared links).
    '/app/**': { ssr: false, headers: { ...securityHeaders, 'X-Robots-Tag': 'noindex, nofollow' } },
    '/en/app/**': { ssr: false, headers: { ...securityHeaders, 'X-Robots-Tag': 'noindex, nofollow' } },
    '/admin/**': { ssr: false, headers: { ...securityHeaders, 'X-Robots-Tag': 'noindex, nofollow' } },
    '/pay/**': { headers: { ...securityHeaders, 'X-Robots-Tag': 'noindex, nofollow' } },
    // Public Etalase: server-rendered, zero client JS (fast on cheap phones, strict CSP holds).
    '/bio/**': { noScripts: true },
    '/api/**': { cache: false }
  },
  compatibilityDate: '2026-10-01',
  nitro: {
    // The host is chosen at build time with NITRO_PRESET (docs/blueprint/19 §4).
    experimental: { asyncContext: false },
    // sanitize-html is CommonJS and require()s the ESM-only htmlparser2; bundling it turns that require into an
    // import, so hosts whose loader rejects require(esm) (Vercel) can still load the admin content routes.
    externals: { inline: ['sanitize-html'] },
    // Read only by the vercel preset: one tick may work for JOBS_TIME_BUDGET_MS (45 s), so allow 60 s.
    vercel: { functions: { maxDuration: 60 } }
  },
  vite: {
    // Dev only: lets an https tunnel set as NUXT_PUBLIC_SITE_URL reach the dev server (Meta login needs https callbacks).
    server: { allowedHosts: [new URL(process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').hostname] }
  },
  eslint: {
    config: {
      stylistic: { commaDangle: 'never', braceStyle: '1tbs' }
    }
  },
  // Inter italic carries the landing headlines (.landing-display / .landing-heading in main.css). Media editor text
  // fonts: only the weights the editor draws with.
  fonts: {
    families: [
      { name: 'Inter', weights: [400, 500, 600, 700, 800, 900], styles: ['normal', 'italic'] },
      { name: 'Plus Jakarta Sans', weights: [800] },
      { name: 'Poppins', weights: [600] },
      { name: 'Bebas Neue', weights: [400] },
      { name: 'Pacifico', weights: [400] }
    ]
  },
  i18n: {
    strategy: 'prefix_except_default',
    defaultLocale: 'id',
    locales: [
      { code: 'id', language: 'id-ID', name: 'Bahasa Indonesia', file: 'id.json' },
      { code: 'en', language: 'en-US', name: 'English', file: 'en.json' }
    ],
    detectBrowserLanguage: false,
    // Absolute hreflang/canonical URLs (docs/blueprint/14 §6).
    baseUrl: process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000'
  },
  // Our own icons, used as i-socialz-<file name> (the brand loader).
  icon: {
    customCollections: [{ prefix: 'socialz', dir: './app/assets/icons' }],
    // Every icon named in our source ships inside the app bundle. Without this each icon set was its own
    // /api/_nuxt_icon function call (1.1–1.5 s cold on a serverless host) and icons popped in after the text.
    // Names that only exist at runtime (admin menu rows in the database) still load from /api/_nuxt_icon.
    clientBundle: {
      scan: { globInclude: ['app/**/*.{vue,ts}', 'shared/**/*.ts'] },
      sizeLimitKb: 512
    }
  }
})
