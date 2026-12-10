<script setup lang="ts">
import { useDebounceFn } from '@vueuse/core'
import { CREATOR_NAV } from '#shared/utils/menus'

/**
 * "Cari atau buat…" (⌘K / Ctrl+K, or the search button in the top bar): jump to any page, start a common action,
 * or find a product or post by name. Products and posts are searched on the server as the creator types.
 */
const { t } = useI18n()
const localePath = useLocalePath()
const auth = useCreatorAuth()

const open = ref(false)
const term = ref('')
const loading = ref(false)
const products = ref<{ id: string, title: string | null, destinationUrl: string }[]>([])
const posts = ref<{ id: string, caption: string | null }[]>([])

defineShortcuts({
  meta_k: {
    usingInput: true,
    handler: () => {
      open.value = !open.value
    }
  }
})

function go(to: string) {
  open.value = false
  void navigateTo(localePath(to))
}

const NAV_LABEL: Record<string, string> = { calendar: 'nav.hubCalendar', posts: 'nav.hubList' }
const actions = computed(() => [
  auth.hasAbility('posts.write') && { id: 'a-compose', label: t('quickSearch.compose'), icon: 'i-lucide-square-pen', onSelect: () => go('/app/compose') },
  auth.hasAbility('links.manage') && { id: 'a-link', label: t('quickSearch.addProduct'), icon: 'i-lucide-link', onSelect: () => go('/app/links') },
  auth.hasAbility('posts.write') && { id: 'a-idea', label: t('quickSearch.newIdea'), icon: 'i-lucide-lightbulb', onSelect: () => go('/app/ideas') },
  auth.hasAbility('autoreply.manage') && { id: 'a-rule', label: t('quickSearch.newRule'), icon: 'i-lucide-message-circle-reply', onSelect: () => go('/app/auto-reply/new') }
].filter(Boolean) as { id: string, label: string, icon: string, onSelect: () => void }[])
const pages = computed(() => [
  ...CREATOR_NAV.filter(item => item.key !== 'compose' && (!item.ability || auth.hasAbility(item.ability)))
    .map(item => ({ id: `p-${item.key}`, label: t(NAV_LABEL[item.key] ?? item.labelKey), icon: item.icon, onSelect: () => go(item.to) })),
  { id: 'p-settings', label: t('nav.settings'), icon: 'i-lucide-settings', onSelect: () => go('/app/settings') },
  { id: 'p-billing', label: t('nav.billing'), icon: 'i-lucide-credit-card', onSelect: () => go('/app/billing') },
  { id: 'p-help', label: t('nav.help'), icon: 'i-lucide-life-buoy', onSelect: () => go('/app/help') }
])

let seq = 0
const searchServer = useDebounceFn(async (q: string) => {
  const mine = ++seq
  if (q.length < 2) {
    products.value = []
    posts.value = []
    loading.value = false
    return
  }
  loading.value = true
  const [linkResult, postResult] = await Promise.all([
    auth.hasAbility('links.manage') ? apiFetch<{ items: typeof products.value }>('/api/app/links', { query: { search: q, limit: 5, archived: 'false' } }).catch(() => null) : null,
    auth.hasAbility('posts.read') ? apiFetch<{ items: typeof posts.value }>('/api/app/posts', { query: { search: q, limit: 5 } }).catch(() => null) : null
  ])
  if (mine !== seq) return
  products.value = linkResult?.items ?? []
  posts.value = postResult?.items ?? []
  loading.value = false
}, 250)
watch(term, value => void searchServer(value.trim()))
watch(open, (value) => {
  if (!value) term.value = ''
})

const groups = computed(() => [
  { id: 'actions', label: t('quickSearch.actions'), items: actions.value },
  { id: 'pages', label: t('quickSearch.pages'), items: pages.value },
  {
    id: 'products',
    label: t('nav.links'),
    ignoreFilter: true,
    items: products.value.map(link => ({ id: `l-${link.id}`, label: link.title || link.destinationUrl, icon: 'i-lucide-tag', onSelect: () => go(`/app/links/${link.id}`) }))
  },
  {
    id: 'posts',
    label: t('nav.posts'),
    ignoreFilter: true,
    items: posts.value.map(post => ({ id: `s-${post.id}`, label: (post.caption || t('posts.noCaption')).slice(0, 90), icon: 'i-lucide-file-text', onSelect: () => go(`/app/posts/${post.id}`) }))
  }
])
</script>

<template>
  <!-- A white field on the grey canvas (a ghost button blended into it), wide like a search box from tablets up. -->
  <UButton
    color="neutral"
    variant="ghost"
    icon="i-lucide-search"
    :aria-label="t('quickSearch.open')"
    class="app-card rounded-full bg-default text-muted ring-1 ring-default hover:bg-default hover:text-default sm:w-56 sm:justify-start sm:ps-3 sm:pe-1.5 xl:w-72"
    :ui="{ leadingIcon: 'text-dimmed' }"
    @click="open = true"
  >
    <span class="hidden flex-1 items-center justify-between gap-2 text-sm sm:inline-flex">
      {{ t('quickSearch.short') }}
      <span class="hidden items-center gap-0.5 lg:inline-flex"><UKbd value="meta" /><UKbd value="K" /></span>
    </span>
  </UButton>
  <UModal
    v-model:open="open"
    :title="t('quickSearch.open')"
    :ui="{ content: 'sm:max-w-xl' }"
  >
    <template #content>
      <UCommandPalette
        v-model:search-term="term"
        :groups="groups"
        :loading="loading"
        :placeholder="t('quickSearch.placeholder')"
        :close="true"
        class="h-[min(70vh,28rem)]"
        @update:open="open = $event"
      />
    </template>
  </UModal>
</template>
