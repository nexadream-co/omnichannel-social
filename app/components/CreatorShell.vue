<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'
import { CREATOR_NAV, CREATOR_NAV_GROUPS, creatorNavMatch, type CreatorNavGroupKey, type CreatorNavItem } from '#shared/utils/menus'

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const auth = useCreatorAuth()
const entitlements = useEntitlements()
onMounted(() => entitlements.load())
// Moments that happened while the creator was away, and the greeting after sign-in.
useMomentWatch()
// The "ink rail + paper desk" tokens (main.css) hang on <html>, so menus and sheets teleported to <body> follow them.
useHead({ htmlAttrs: { class: 'creator-app' } })
// Hidden when the plan already has every feature, or when this role can't buy (docs/blueprint/06 §6).
// The trial countdown and a payment that is late show even on the top plan.
const showUpgradeCard = computed(() => {
  const e = entitlements.data.value
  if (!e || !auth.hasAbility('billing.manage')) return false
  return !entitlements.hasEveryFeature.value || e.isTrialing || e.isInGrace
})

const canCompose = computed(() => auth.hasAbility('posts.write'))

const visibleNav = computed(() => CREATOR_NAV.filter(item => !item.ability || auth.hasAbility(item.ability)))

// A feature that just flipped to unlocked (after paying) shows an open lock for a moment instead of the closed one.
const justUnlocked = ref(new Set<string>())
watch(() => entitlements.data.value?.features, (next, prev) => {
  if (!next || !prev) return
  for (const item of CREATOR_NAV) {
    if (!item.feature || prev[item.feature] || !next[item.feature]) continue
    justUnlocked.value = new Set(justUnlocked.value).add(item.key)
    setTimeout(() => {
      const rest = new Set(justUnlocked.value)
      rest.delete(item.key)
      justUnlocked.value = rest
    }, 1200)
  }
})

// Plan-gated entries never hide: they show a lock and the page explains the upgrade (docs/blueprint/04 §2.2).
function lockIcon(item: CreatorNavItem): string | undefined {
  if (justUnlocked.value.has(item.key)) return 'i-lucide-lock-open'
  return item.feature && entitlements.data.value && !entitlements.has(item.feature) ? 'i-lucide-lock' : undefined
}

const current = computed(() => creatorNavMatch(route.path, localePath))
const isActive = (item: CreatorNavItem) => current.value?.key === item.key
const groupActive = (key: CreatorNavGroupKey) => current.value?.group === key
const onPath = (to: string) => route.path === localePath(to)

// Lit entry: a white pill with ink text on the ink rail.
const ACTIVE = { class: 'before:bg-inverted! text-inverted! font-semibold', ui: { linkLeadingIcon: 'text-inverted!', linkTrailingIcon: 'text-inverted/60!' } }
const IDLE = { class: 'text-muted hover:text-highlighted', ui: { linkLeadingIcon: 'text-dimmed group-hover:text-highlighted' } }

function leaf(item: CreatorNavItem): NavigationMenuItem {
  const style = isActive(item) ? ACTIVE : IDLE
  return { label: t(item.labelKey), icon: item.icon, to: localePath(item.to), active: isActive(item), trailingIcon: lockIcon(item), ...style }
}

/** Rail entries in CREATOR_NAV order; each group becomes one dropdown where its first page sits, open while inside it. */
const railItems = computed<NavigationMenuItem[]>(() => {
  const out: NavigationMenuItem[] = []
  const seen = new Set<string>()
  for (const item of visibleNav.value) {
    if (item.key === 'compose') continue
    if (!item.group) {
      out.push(leaf(item))
      continue
    }
    if (seen.has(item.group)) continue
    seen.add(item.group)
    const group = CREATOR_NAV_GROUPS.find(g => g.key === item.group)!
    const active = groupActive(group.key)
    out.push({
      label: t(group.labelKey),
      icon: group.icon,
      value: group.key,
      defaultOpen: active,
      active,
      class: active ? 'text-highlighted font-semibold' : IDLE.class,
      ui: active ? { linkLeadingIcon: 'text-primary' } : IDLE.ui,
      children: visibleNav.value.filter(child => child.group === group.key).map(leaf)
    })
  }
  return out
})

/** Phone bottom nav: pages and groups flagged bottomNav (a group opens its first page). */
interface DockEntry { key: string, labelKey: string, icon: string, to: string, active: boolean }
const dock = computed<DockEntry[]>(() => [
  ...visibleNav.value.filter(item => item.bottomNav).map(item => ({ key: item.key, labelKey: item.labelKey, icon: item.icon, to: item.to, active: isActive(item) })),
  ...CREATOR_NAV_GROUPS.filter(group => group.bottomNav && visibleNav.value.some(item => item.group === group.key))
    .map(group => ({ key: group.key, labelKey: group.labelKey, icon: group.icon, to: group.to, active: groupActive(group.key) }))
].sort((a, b) => order(a.key) - order(b.key)))
function order(key: string) {
  const index = CREATOR_NAV.findIndex(item => item.key === key || item.group === key)
  return index < 0 ? 99 : index
}
const bottomLeft = computed(() => dock.value.slice(0, 2))
const bottomRight = computed(() => dock.value.slice(2))
const navColumns = computed(() => dock.value.length + 1 + (canCompose.value ? 1 : 0))

// "Lainnya": the product tools first, then each group under its own caption. The Postingan pages are reached from
// the bottom nav and the page's own dropdown.
const moreSections = computed(() => {
  const loose = visibleNav.value.filter(item => !item.group && !item.bottomNav && !item.bottomNavCenter)
  return [
    { key: 'tools', label: null as string | null, items: loose },
    ...CREATOR_NAV_GROUPS.filter(group => group.key !== 'posts').map(group => ({
      key: group.key,
      label: t(group.labelKey),
      items: visibleNav.value.filter(item => item.group === group.key)
    }))
  ].filter(section => section.items.length)
})

// Focus mode: a page with a sticky action bar hides the phone bottom nav (StickyActionBar counts itself in).
const actionBars = useState<number>('shell:actionBars', () => 0)
// Phone navbar shows the page title once the page's own heading has scrolled away (CommandBar sets it).
const pageTitle = useState<{ title: string, visible: boolean }>('shell:pageTitle', () => ({ title: '', visible: true }))
const moreOpen = ref(false)
watch(() => route.fullPath, () => {
  moreOpen.value = false
})
</script>

<template>
  <UDashboardGroup
    unit="rem"
    storage="cookie"
    storage-key="socialz-creator-rail"
  >
    <UDashboardSidebar
      id="creator-rail"
      collapsible
      :default-size="16"
      :collapsed-size="4.5"
      class="app-rail dark"
      :ui="{ root: 'hidden lg:flex overflow-hidden border-e-0 lg:m-2 lg:me-0 lg:min-h-0 lg:h-[calc(100svh-1rem)] lg:rounded-3xl text-default motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out', header: 'h-18', body: 'overflow-x-hidden', footer: 'flex-col items-stretch gap-2 py-3' }"
    >
      <template #header="{ collapsed }">
        <NuxtLink
          :to="localePath('/app')"
          :aria-label="collapsed ? t('app.name') : undefined"
          class="group flex items-center gap-2.5 min-w-0 text-lg text-highlighted"
          :class="collapsed ? 'w-full justify-center' : ''"
        >
          <BrandMark class="size-8" />
          <span
            v-if="!collapsed"
            class="app-display truncate"
          >{{ t('app.name') }}</span>
        </NuxtLink>
      </template>

      <template #default="{ collapsed }">
        <UButton
          v-if="canCompose"
          :to="localePath('/app/compose')"
          icon="i-lucide-plus"
          :label="collapsed ? undefined : t('nav.compose')"
          :square="collapsed"
          block
          size="lg"
          class="compose-gradient mb-3 rounded-full text-white"
        />
        <UNavigationMenu
          :items="railItems"
          orientation="vertical"
          :collapsed="collapsed"
          tooltip
          popover
          class="relative isolate"
          :ui="{
            link: collapsed ? 'rounded-full justify-center px-2.5 py-2' : 'rounded-full px-3 py-2',
            linkLeadingIcon: 'motion-safe:transition-transform motion-safe:duration-200 group-hover:scale-110',
            childList: 'ms-5 border-s-0 space-y-0.5 mt-0.5',
            childItem: 'ps-0',
            childLink: 'rounded-full px-3 py-1.5'
          }"
        />
        <RailAccounts :collapsed="collapsed" />
      </template>

      <template #footer="{ collapsed }">
        <RailUpgradeCard
          v-if="showUpgradeCard"
          :collapsed="collapsed"
        />
        <div
          class="flex gap-1"
          :class="collapsed ? 'flex-col-reverse items-center' : 'items-center'"
        >
          <div class="min-w-0 flex-1">
            <CreatorUserMenu
              placement="sidebar"
              :collapsed="collapsed"
            />
          </div>
          <UDashboardSidebarCollapse />
        </div>
      </template>
    </UDashboardSidebar>

    <UDashboardPanel
      id="creator-main"
      :ui="{ root: 'lg:not-last:border-e-0', body: 'pb-28 lg:pb-8 sm:px-6 lg:px-8' }"
    >
      <template #header>
        <UDashboardNavbar
          :toggle="false"
          :ui="{ root: 'border-b-0 lg:px-8', right: 'gap-1' }"
        >
          <template #left>
            <div class="flex min-w-0 items-center gap-2 lg:hidden">
              <NuxtLink
                :to="localePath('/app')"
                class="group flex items-center gap-1.5 text-highlighted shrink-0"
              >
                <BrandMark class="size-7" />
                <span class="app-display text-lg">{{ t('app.name') }}</span>
              </NuxtLink>
              <Transition name="fade">
                <span
                  v-if="pageTitle.title && !pageTitle.visible"
                  class="truncate border-l border-accented pl-2 text-sm font-semibold text-highlighted"
                >{{ pageTitle.title }}</span>
              </Transition>
            </div>
          </template>
          <template #right>
            <QuickSearch />
            <NotificationMenu audience="creator" />
            <!-- Desktop: the account card sits at the bottom of the rail instead (#4). -->
            <div class="lg:hidden">
              <CreatorUserMenu />
            </div>
          </template>
        </UDashboardNavbar>
        <ImpersonationBanner />
        <TrialBanner />
      </template>

      <template #body>
        <slot />
      </template>
    </UDashboardPanel>

    <!-- Phone: a floating ink dock with a raised "Buat" in the centre (docs/blueprint/13 §5) -->
    <nav
      v-show="actionBars === 0"
      class="app-rail dark lg:hidden fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-40 mx-auto max-w-lg rounded-3xl text-default shadow-[0_18px_40px_-12px_rgb(0_0_0/0.45)]"
      :aria-label="t('shell.mainNav')"
    >
      <ul
        class="grid"
        :style="{ gridTemplateColumns: `repeat(${navColumns}, minmax(0, 1fr))` }"
      >
        <li
          v-for="item in bottomLeft"
          :key="item.key"
        >
          <NuxtLink
            :to="localePath(item.to)"
            class="flex flex-col items-center gap-0.5 py-2.5 text-[11px]"
            :class="item.active ? 'text-highlighted font-semibold' : 'text-dimmed'"
          >
            <UIcon
              :name="item.icon"
              class="size-5"
              :class="item.active ? 'text-primary motion-safe:animate-nav-pop' : ''"
            />
            <span class="truncate max-w-full px-1">{{ t(item.labelKey) }}</span>
          </NuxtLink>
        </li>
        <li v-if="canCompose">
          <NuxtLink
            :to="localePath('/app/compose')"
            class="flex flex-col items-center gap-0.5 pb-2.5 text-[11px]"
            :class="onPath('/app/compose') ? 'text-highlighted' : 'text-dimmed'"
            :aria-label="t('nav.compose')"
          >
            <span class="-mt-6 grid size-14 place-items-center rounded-full bg-brand-600 text-white shadow-[0_10px_24px_-8px_var(--color-brand-500)] ring-[5px] ring-(--app-canvas)">
              <UIcon
                name="i-lucide-plus"
                class="size-6"
                :class="onPath('/app/compose') ? 'motion-safe:animate-nav-pop' : ''"
              />
            </span>
            <span class="font-medium">{{ t('nav.create') }}</span>
          </NuxtLink>
        </li>
        <li
          v-for="item in bottomRight"
          :key="item.key"
        >
          <NuxtLink
            :to="localePath(item.to)"
            class="flex flex-col items-center gap-0.5 py-2.5 text-[11px]"
            :class="item.active ? 'text-highlighted font-semibold' : 'text-dimmed'"
          >
            <UIcon
              :name="item.icon"
              class="size-5"
              :class="item.active ? 'text-primary motion-safe:animate-nav-pop' : ''"
            />
            <span class="truncate max-w-full px-1">{{ t(item.labelKey) }}</span>
          </NuxtLink>
        </li>
        <li>
          <button
            type="button"
            class="w-full flex flex-col items-center gap-0.5 py-2.5 text-[11px] text-dimmed"
            @click="moreOpen = true"
          >
            <UIcon
              name="i-lucide-ellipsis"
              class="size-5"
            />
            <span>{{ t('nav.more') }}</span>
          </button>
        </li>
      </ul>
    </nav>
    <UDrawer
      v-model:open="moreOpen"
      :title="t('nav.more')"
    >
      <template #body>
        <div class="space-y-4">
          <section
            v-for="section in moreSections"
            :key="section.key"
          >
            <h3
              v-if="section.label"
              class="mb-2 px-1 text-xs font-semibold text-muted"
            >
              {{ section.label }}
            </h3>
            <ul class="grid grid-cols-3 gap-2">
              <li
                v-for="item in section.items"
                :key="item.key"
              >
                <NuxtLink
                  :to="localePath(item.to)"
                  class="relative flex min-h-20 flex-col items-center justify-center gap-2 rounded-xl bg-elevated p-2 text-center text-xs font-medium text-highlighted motion-safe:transition-colors hover:bg-accented active:bg-accented"
                >
                  <span class="grid size-9 place-items-center rounded-full bg-default text-primary shadow-(--app-shadow-card)">
                    <UIcon
                      :name="item.icon"
                      class="size-5"
                    />
                  </span>
                  <span class="max-w-full break-words">{{ t(item.labelKey) }}</span>
                  <Transition name="fade">
                    <UIcon
                      v-if="lockIcon(item)"
                      :name="lockIcon(item)!"
                      class="absolute right-1.5 top-1.5 size-3.5 text-muted"
                    />
                  </Transition>
                </NuxtLink>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </UDrawer>
    <ConfirmDialog />
    <UpgradeDialog />
    <MediaEditorHost />
  </UDashboardGroup>
</template>
