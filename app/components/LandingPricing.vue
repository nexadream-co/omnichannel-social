<script setup lang="ts">
interface Plan { slug: string, name: string, description: string | null, priceMonthly: number, priceYearly: number, trialDays: number, limits: Record<string, number>, features: Record<string, boolean> }
const props = defineProps<{ plans: Plan[], trialPlanSlug: string, registrationOpen: boolean }>()
const { t, locale } = useI18n()
const localePath = useLocalePath()
const period = ref<'monthly' | 'yearly'>('monthly')
const price = (p: Plan) => (period.value === 'yearly' ? p.priceYearly : p.priceMonthly)
// Yearly is shown as a monthly figure first (display only; the amount charged stays the integer yearly price).
const shownPrice = (p: Plan) => (period.value === 'yearly' && p.priceYearly > 0 ? Math.round(p.priceYearly / 12) : price(p))
const formatPrice = (n: number) => formatIDR(n, locale.value)
const save = computed(() => Math.max(0, ...props.plans.filter(p => p.priceMonthly > 0 && p.priceYearly > 0).map(p => Math.round((1 - p.priceYearly / (p.priceMonthly * 12)) * 100))))
const { lines: planLines } = usePlanLines()
const featured = computed(() => props.trialPlanSlug)
// Signed in: a paid plan opens Langganan to upgrade, the free plan just opens the app.
const { signedIn } = usePublicSession()
const planTarget = (p: Plan) => localePath(!signedIn.value ? '/app/auth/register' : price(p) > 0 ? '/app/billing' : '/app')
</script>

<template>
  <div class="space-y-8">
    <div class="flex justify-center">
      <UTabs
        v-model="period"
        :items="[{ value: 'monthly', label: t('landing.monthly') }, { value: 'yearly', label: save ? `${t('landing.yearly')} · ${t('landing.yearlySave', { n: save })}` : t('landing.yearly') }]"
        :content="false"
        :ui="{ list: 'rounded-full bg-(--landing-card) ring-1 ring-(--landing-hairline)', indicator: 'rounded-full' }"
      />
    </div>
    <div
      class="grid gap-x-6 gap-y-8 mx-auto md:grid-rows-[auto_auto_1fr_auto]"
      :class="plans.length >= 3 ? 'md:grid-cols-3 max-w-6xl' : 'md:grid-cols-2 max-w-4xl'"
    >
      <div
        v-for="plan in plans"
        :key="plan.slug"
        v-reveal
        class="landing-card relative rounded-[1.25rem] p-7 flex flex-col gap-5 md:grid md:row-span-4 md:grid-rows-subgrid"
        :class="plan.slug === featured ? 'order-first sm:order-none outline-2 outline-primary' : ''"
      >
        <UBadge
          v-if="plan.slug === featured && plan.trialDays > 0"
          class="absolute -top-3 left-7 rounded-full px-3"
          :label="t('landing.trialBadge', { n: plan.trialDays })"
        />
        <div>
          <h3 class="text-2xl font-bold italic text-highlighted">
            {{ plan.name }}
          </h3>
          <p
            v-if="plan.description"
            class="text-sm text-muted mt-1"
          >
            {{ plan.description }}
          </p>
        </div>
        <div>
          <p>
            <span class="text-4xl font-black italic tracking-tight text-highlighted">
              <TickNumber
                v-if="price(plan) > 0"
                :value="shownPrice(plan)"
                :format="formatPrice"
                :duration="250"
              />
              <template v-else>{{ t('landing.free') }}</template>
            </span>
            <span
              v-if="price(plan) > 0"
              class="text-muted"
            >{{ t('landing.perMonth') }}</span>
          </p>
          <p
            v-if="price(plan) > 0 && period === 'yearly'"
            class="mt-1 text-xs text-muted"
          >
            {{ t('landing.yearlyBilled', { total: formatIDR(plan.priceYearly, locale) }) }}
          </p>
        </div>
        <ul class="space-y-2 text-sm flex-1 md:content-start">
          <li
            v-for="item in planLines(plan)"
            :key="item"
            class="flex gap-2"
          >
            <UIcon
              name="i-lucide-check"
              class="size-4 text-primary shrink-0 mt-0.5"
            />
            <span>{{ item }}</span>
          </li>
        </ul>
        <UButton
          v-if="registrationOpen || signedIn"
          :to="planTarget(plan)"
          size="lg"
          block
          class="rounded-full"
          :variant="plan.slug === featured ? 'solid' : 'outline'"
          :label="price(plan) > 0 ? t('landing.choose', { plan: plan.name }) : t(signedIn ? 'landing.ctaApp' : 'landing.startFree')"
        />
      </div>
    </div>
    <p
      v-if="!signedIn"
      class="text-center text-sm text-muted"
    >
      {{ t('landing.noCard') }}
    </p>
  </div>
</template>
