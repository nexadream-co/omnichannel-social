<script setup lang="ts">
interface Site { company: { name: string, tagline: string, legalName: string, email: string, phone: string, address: string, whatsapp: string, instagram: string, threads: string, tiktok: string, youtube: string } }

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const { data: site } = await useFetch<Site>('/api/public/site')

// lang + hreflang alternates for id/en (docs/blueprint/14 §6).
const localeHead = useLocaleHead({ seo: true })
useHead(() => ({ htmlAttrs: { lang: localeHead.value.htmlAttrs?.lang }, link: localeHead.value.link, meta: localeHead.value.meta }))
// Site-wide share card: every public page gets the brand image, site name and its own canonical URL as og:url.
const siteUrl = useRuntimeConfig().public.siteUrl.replace(/\/+$/, '')
const canonical = computed(() => localeHead.value.link?.find(link => link.rel === 'canonical')?.href || `${siteUrl}${route.path}`)
useSeoMeta({
  ogSiteName: () => site.value?.company.name || 'Socialz.id',
  ogUrl: () => canonical.value,
  ogImage: `${siteUrl}/og-image.png`,
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageAlt: () => t('landing.heroTitle'),
  ogImageType: 'image/png',
  twitterCard: 'summary_large_image',
  twitterImage: `${siteUrl}/og-image.png`
})

const onLanding = computed(() => route.path === localePath('/'))
const sections = computed(() => [
  { id: 'fitur', label: t('landing.nav.features') },
  { id: 'cara-kerja', label: t('landing.nav.how') },
  { id: 'harga', label: t('landing.nav.pricing') },
  { id: 'faq', label: t('landing.nav.faq') },
  { id: 'kontak', label: t('landing.nav.contact') }
])
const sectionLink = (id: string) => (onLanding.value ? `#${id}` : `${localePath('/')}#${id}`)
const menuOpen = ref(false)
watch(() => route.fullPath, () => {
  menuOpen.value = false
})

// A signed-in creator gets one way back into the app instead of "Masuk / Coba gratis".
const { signedIn, check: checkSession } = usePublicSession()
onMounted(checkSession)

// Highlight the landing section in view, so the nav shows where the reader is.
const activeSection = ref<string | null>(null)
let sectionObserver: IntersectionObserver | null = null
function observeSections() {
  sectionObserver?.disconnect()
  activeSection.value = null
  if (!onLanding.value) return
  sectionObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) activeSection.value = entry.target.id
    }
  }, { rootMargin: '-45% 0px -50% 0px' })
  for (const s of sections.value) {
    const el = document.getElementById(s.id)
    if (el) sectionObserver.observe(el)
  }
}
onMounted(() => {
  observeSections()
  watch(onLanding, () => nextTick(observeSections))
})
onBeforeUnmount(() => sectionObserver?.disconnect())

const appVersion = useRuntimeConfig().public.appVersion
const year = new Date().getFullYear()

// Footer menu groups. Section links reuse the landing anchors; "Perusahaan" points at Nexadream's own site.
const footerGroups = computed(() => [
  { title: t('landing.footer.product'), links: [
    { label: t('landing.nav.features'), to: sectionLink('fitur') },
    { label: t('landing.nav.how'), to: sectionLink('cara-kerja') },
    { label: t('landing.nav.pricing'), to: localePath('/harga') },
    { label: t('landing.nav.faq'), to: sectionLink('faq') }
  ] },
  { title: t('landing.footer.features'), links: [
    { label: t('nav.calendar'), to: sectionLink('fitur') },
    { label: t('nav.links'), to: sectionLink('fitur') },
    { label: t('nav.bio'), to: sectionLink('fitur') },
    { label: t('nav.autoReply'), to: sectionLink('fitur') }
  ] },
  { title: t('landing.footer.help'), links: [
    { label: t('landing.footer.helpCenter'), to: localePath('/page/bantuan') },
    { label: t('landing.nav.contact'), to: sectionLink('kontak') },
    signedIn.value
      ? { label: t('landing.ctaApp'), to: localePath('/app') }
      : { label: t('landing.ctaLogin'), to: localePath('/app/auth/login') }
  ] },
  { title: t('landing.footer.company'), links: [
    { label: t('landing.footer.about'), to: 'https://nexadream.id', external: true },
    { label: t('landing.footer.otherProducts'), to: 'https://nexadream.id/products', external: true },
    { label: t('landing.footer.blog'), to: 'https://blog.nexadream.id', external: true },
    { label: t('landing.footer.careers'), to: 'https://nexadream.id/careers', external: true }
  ] },
  { title: t('landing.footer.legal'), links: [
    { label: t('auth.privacy'), to: localePath('/privacy') },
    { label: t('auth.terms'), to: localePath('/terms') },
    { label: t('landing.footer.paymentPolicy'), to: localePath('/page/kebijakan-pembayaran') },
    { label: t('legal.deleteShort'), to: localePath('/hapus-akun') }
  ] }
] as { title: string, links: { label: string, to: string, external?: boolean }[] }[])

const socials = computed(() => {
  const c = site.value?.company
  if (!c) return []
  const handle = (v: string) => v.replace(/^@/, '').replace(/^https?:\/\/[^/]+\//, '')
  return [
    c.instagram && { icon: 'i-simple-icons-instagram', label: 'Instagram', to: `https://instagram.com/${handle(c.instagram)}` },
    c.threads && { icon: 'i-simple-icons-threads', label: 'Threads', to: `https://threads.net/@${handle(c.threads)}` },
    c.tiktok && { icon: 'i-simple-icons-tiktok', label: 'TikTok', to: `https://tiktok.com/@${handle(c.tiktok)}` },
    c.youtube && { icon: 'i-simple-icons-youtube', label: 'YouTube', to: c.youtube.startsWith('http') ? c.youtube : `https://youtube.com/@${handle(c.youtube)}` },
    c.whatsapp && { icon: 'i-simple-icons-whatsapp', label: 'WhatsApp', to: `https://wa.me/${c.whatsapp.replace(/\D/g, '')}` }
  ].filter(Boolean) as { icon: string, label: string, to: string }[]
})
</script>

<template>
  <div class="landing-canvas min-h-dvh flex flex-col overflow-x-clip">
    <header class="sticky top-0 z-40 bg-(--landing-canvas)/80 backdrop-blur-md">
      <UContainer class="h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-4">
        <NuxtLink
          :to="localePath('/')"
          class="group flex items-center gap-2 shrink-0"
        >
          <BrandMark class="size-8" />
          <span class="landing-display text-2xl">{{ site?.company.name || t('app.name') }}</span>
        </NuxtLink>
        <nav class="hidden lg:flex items-center gap-1 rounded-full bg-(--landing-card)/70 p-1 ring-1 ring-(--landing-hairline)">
          <UButton
            v-for="s in sections"
            :key="s.id"
            :to="sectionLink(s.id)"
            :color="activeSection === s.id ? 'primary' : 'neutral'"
            :variant="activeSection === s.id ? 'soft' : 'ghost'"
            class="rounded-full"
            :label="s.label"
          />
        </nav>
        <div class="flex items-center gap-1">
          <LocaleSwitch />
          <!-- On a phone the header holds only logo, language and menu: the hero and the menu both carry this button. -->
          <UButton
            v-if="signedIn"
            :to="localePath('/app')"
            class="hidden sm:inline-flex rounded-full px-4"
            :label="t('landing.ctaApp')"
          />
          <template v-else>
            <UButton
              :to="localePath('/app/auth/login')"
              variant="ghost"
              color="neutral"
              :label="t('landing.ctaLogin')"
              class="hidden sm:inline-flex rounded-full"
            />
            <UButton
              :to="localePath('/app/auth/register')"
              :label="t('landing.ctaRegister')"
              class="hidden sm:inline-flex rounded-full px-4"
            />
          </template>
          <UButton
            class="lg:hidden rounded-full"
            color="neutral"
            variant="ghost"
            icon="i-lucide-menu"
            :aria-label="t('nav.more')"
            @click="menuOpen = true"
          />
        </div>
      </UContainer>
    </header>
    <USlideover
      v-model:open="menuOpen"
      side="right"
      :title="site?.company.name || t('app.name')"
    >
      <template #body>
        <nav class="flex flex-col gap-1">
          <UButton
            v-for="s in sections"
            :key="s.id"
            :to="sectionLink(s.id)"
            color="neutral"
            variant="ghost"
            size="lg"
            block
            class="justify-start"
            :label="s.label"
            @click="menuOpen = false"
          />
        </nav>
        <div class="mt-6 grid gap-2">
          <UButton
            v-if="signedIn"
            :to="localePath('/app')"
            size="lg"
            block
            :label="t('landing.ctaApp')"
          />
          <template v-else>
            <UButton
              :to="localePath('/app/auth/register')"
              size="lg"
              block
              :label="t('landing.ctaRegister')"
            />
            <UButton
              :to="localePath('/app/auth/login')"
              size="lg"
              block
              color="neutral"
              variant="outline"
              :label="t('landing.ctaLogin')"
            />
          </template>
        </div>
      </template>
    </USlideover>

    <main class="flex-1">
      <slot />
    </main>

    <footer class="border-t border-(--landing-hairline) pt-12 pb-8 text-sm">
      <UContainer class="grid gap-10 lg:grid-cols-[1.4fr_3fr]">
        <div class="space-y-3">
          <NuxtLink
            :to="localePath('/')"
            class="group inline-flex items-center gap-2"
          >
            <BrandMark class="size-7" />
            <span class="landing-display text-xl">{{ site?.company.name || t('app.name') }}</span>
          </NuxtLink>
          <p class="text-muted max-w-xs">
            {{ site?.company.tagline }}
          </p>
          <p
            v-if="site?.company.legalName || site?.company.address"
            class="text-xs text-dimmed whitespace-pre-line"
          >
            {{ [site?.company.legalName, site?.company.address].filter(Boolean).join('\n') }}
          </p>
          <div
            v-if="socials.length"
            class="flex gap-3 pt-1"
          >
            <a
              v-for="s in socials"
              :key="s.label"
              :href="s.to"
              target="_blank"
              rel="noopener"
              :aria-label="s.label"
              class="text-muted hover:text-default"
            >
              <UIcon
                :name="s.icon"
                class="size-5"
              />
            </a>
          </div>
        </div>
        <nav
          class="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:grid-cols-5"
          :aria-label="t('landing.footer.navLabel')"
        >
          <div
            v-for="group in footerGroups"
            :key="group.title"
            class="space-y-2.5"
          >
            <p class="font-medium text-highlighted">
              {{ group.title }}
            </p>
            <template
              v-for="link in group.links"
              :key="link.label"
            >
              <a
                v-if="link.external"
                :href="link.to"
                target="_blank"
                rel="noopener"
                class="block text-muted hover:text-default"
              >{{ link.label }}</a>
              <NuxtLink
                v-else
                :to="link.to"
                class="block text-muted hover:text-default"
              >
                {{ link.label }}
              </NuxtLink>
            </template>
          </div>
        </nav>
      </UContainer>
      <UContainer class="mt-10 flex flex-col-reverse gap-4 border-t border-(--landing-hairline) pt-6 text-xs text-dimmed sm:flex-row sm:items-center sm:justify-between">
        <p class="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span>© {{ year }} Socialz {{ t('landing.footer.by') }}</span>
          <a
            href="https://nexadream.id"
            target="_blank"
            rel="noopener"
            class="inline-flex items-center gap-1 font-medium text-muted hover:text-default"
          >
            <img
              src="/brand/nexadream.png"
              alt=""
              width="22"
              height="16"
              class="h-3.5 w-auto"
            >
            Nexadream
          </a>
          <span aria-hidden="true">·</span>
          <span>v{{ appVersion }}</span>
        </p>
        <ThemeSwitch />
      </UContainer>
    </footer>
  </div>
</template>
