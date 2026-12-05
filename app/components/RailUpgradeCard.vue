<script setup lang="ts">
/**
 * The upgrade nudge at the bottom of the desktop rail: a small gradient card that says where the creator stands
 * (trial days left, a late payment, or the free plan) and one button to the plans. Collapsed rail: a square gradient
 * button with the same words in a tooltip. Shown only to roles that can buy (CreatorShell).
 */
defineProps<{ collapsed?: boolean }>()

const { t, locale } = useI18n()
const localePath = useLocalePath()
const entitlements = useEntitlements()
const data = computed(() => entitlements.data.value)
// A late payment goes to the page (the pending payment is there); otherwise straight to the plan cards.
const plansLink = computed(() => localePath(data.value?.isInGrace ? '/app/billing' : { path: '/app/billing', query: { plans: '1' } }))

const state = computed(() => {
  const e = data.value
  if (!e) return null
  if (e.isInGrace) {
    return {
      icon: 'i-lucide-alert-triangle',
      eyebrow: t('railUpgrade.graceEyebrow'),
      title: t('railUpgrade.graceTitle'),
      body: e.graceEndsAt ? t('railUpgrade.graceBody', { date: formatDate(e.graceEndsAt, { locale: locale.value }) }) : '',
      cta: t('trialBanner.pay')
    }
  }
  if (e.isTrialing && e.trialDaysRemaining !== null) {
    return {
      icon: 'i-lucide-hourglass',
      eyebrow: t('railUpgrade.trialEyebrow', { plan: e.planName }),
      title: e.trialDaysRemaining <= 0 ? t('railUpgrade.trialToday') : t('railUpgrade.trialTitle', { n: e.trialDaysRemaining }),
      body: t('railUpgrade.trialBody'),
      cta: t('trialBanner.choose')
    }
  }
  return {
    icon: 'i-lucide-sparkles',
    eyebrow: t('railUpgrade.planEyebrow', { plan: e.planName }),
    title: t('railUpgrade.planTitle'),
    body: t('railUpgrade.planBody'),
    cta: t('upgrade.rail')
  }
})
</script>

<template>
  <template v-if="state">
    <UTooltip
      v-if="collapsed"
      :text="`${state.title} · ${state.cta}`"
      :content="{ side: 'right' }"
    >
      <NuxtLink
        :to="plansLink"
        :aria-label="`${state.title}. ${state.cta}`"
        class="upgrade-gradient mx-auto grid size-10 place-items-center rounded-full text-white"
      >
        <UIcon
          :name="state.icon"
          class="size-5"
        />
      </NuxtLink>
    </UTooltip>
    <NuxtLink
      v-else
      :to="plansLink"
      class="upgrade-gradient group relative block overflow-hidden rounded-2xl p-3.5 text-white"
    >
      <UIcon
        :name="state.icon"
        class="pointer-events-none absolute -right-3 -top-3 size-16 text-white/15 motion-safe:transition-transform motion-safe:duration-500 group-hover:rotate-12"
        aria-hidden="true"
      />
      <p class="text-[11px] font-semibold uppercase tracking-wide text-white/75">
        {{ state.eyebrow }}
      </p>
      <p class="mt-0.5 text-base font-bold leading-snug">
        {{ state.title }}
      </p>
      <p
        v-if="state.body"
        class="mt-1 text-xs leading-relaxed text-white/85 [@media(max-height:820px)]:hidden"
      >
        {{ state.body }}
      </p>
      <span class="mt-3 [@media(max-height:820px)]:mt-2 inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-brand-700">
        {{ state.cta }}
        <UIcon
          name="i-lucide-arrow-right"
          class="size-3.5 motion-safe:transition-transform group-hover:translate-x-0.5"
        />
      </span>
    </NuxtLink>
  </template>
</template>
