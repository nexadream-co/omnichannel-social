<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { CREATOR_NAV, creatorNavMatch } from '#shared/utils/menus'

/**
 * The pages of Postingan (Kalender, Board, Semua postingan, Galeri Media, Template). On a desktop the sidebar lists them
 * in its Postingan dropdown, so nothing is drawn here; phones and tablets have no sidebar and get one dropdown button
 * naming the current page instead of a row of tabs. Each page keeps its own address (/app/posts?tab=failed works).
 */
const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const auth = useCreatorAuth()

const pages = computed(() => CREATOR_NAV.filter(item => item.group === 'posts' && (!item.ability || auth.hasAbility(item.ability))))
const current = computed(() => creatorNavMatch(route.path, localePath))
const items = computed<DropdownMenuItem[]>(() => pages.value.map(item => ({
  label: t(item.labelKey),
  icon: item.icon,
  to: localePath(item.to),
  type: 'checkbox' as const,
  checked: current.value?.key === item.key
})))
</script>

<template>
  <nav
    :aria-label="t('nav.postsHub')"
    class="mb-3 lg:hidden"
  >
    <UDropdownMenu
      :items="items"
      :content="{ align: 'start' }"
      :ui="{ content: 'min-w-56' }"
    >
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        :icon="current?.icon"
        trailing-icon="i-lucide-chevron-down"
        :aria-label="t('nav.postsSection')"
        class="app-card rounded-full bg-default ps-3 pe-2.5 font-semibold text-highlighted hover:bg-default"
        :label="current ? `${t('nav.postsHub')} · ${t(current.labelKey)}` : t('nav.postsHub')"
      />
    </UDropdownMenu>
  </nav>
</template>
