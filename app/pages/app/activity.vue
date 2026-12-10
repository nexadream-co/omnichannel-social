<script setup lang="ts">
interface Row { id: string, action: string, label: string, actorName: string | null, byStaff: boolean, createdAt: string }
interface Page { items: Row[], meta: { page: number, pageCount: number, total: number, retentionDays: number } }

definePageMeta({ layout: 'creator' })
const { t, locale } = useI18n()
const entitlements = useEntitlements()
useHead({ title: () => t('activityLog.title') })

const page = ref(1)
const data = ref<Page | null>(null)
const loading = ref(true)
const locked = computed(() => entitlements.data.value !== null && !entitlements.has('activityLog'))

async function load() {
  if (locked.value) return
  loading.value = true
  try {
    data.value = await apiFetch<Page>('/api/app/activity', { query: { page: page.value, limit: 25 } })
  } finally {
    loading.value = false
  }
}
onMounted(async () => {
  await entitlements.load()
  await load()
})
watch(page, load)

const when = (iso: string) => new Intl.DateTimeFormat(locale.value === 'en' ? 'en-GB' : 'id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
</script>

<template>
  <div class="w-full max-w-3xl mx-auto space-y-6">
    <CommandBar
      :title="t('activityLog.title')"
      :description="data?.meta.retentionDays ? t('activityLog.subtitleDays', { n: data.meta.retentionDays }) : t('activityLog.subtitle')"
    />

    <LockedFeatureCard
      v-if="locked"
      :title="t('activityLog.locked')"
      :body="t('activityLog.lockedBody')"
      :points="[{ icon: 'i-lucide-user-check', text: t('activityLog.point1') }, { icon: 'i-lucide-shield-check', text: t('activityLog.point2') }]"
    />

    <UCard
      v-else
      :ui="{ body: 'p-0 sm:p-0' }"
    >
      <div
        v-if="loading && !data"
        class="space-y-3 p-4"
      >
        <USkeleton
          v-for="n in 5"
          :key="n"
          class="h-10"
        />
      </div>
      <EmptyState
        v-else-if="!data?.items.length"
        compact
        icon="i-lucide-scroll-text"
        :title="t('activityLog.empty')"
        :description="t('activityLog.emptyBody')"
      />
      <ul
        v-else
        class="divide-y divide-default"
      >
        <li
          v-for="row in data.items"
          :key="row.id"
          class="flex items-start justify-between gap-3 px-4 py-3"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium text-highlighted">
              {{ row.label }}
            </p>
            <p class="text-xs text-muted">
              {{ row.actorName || t('activityLog.system') }}
              <UBadge
                v-if="row.byStaff"
                size="sm"
                color="neutral"
                variant="subtle"
                class="ms-1"
                :label="t('activityLog.byStaff')"
              />
            </p>
          </div>
          <time
            :datetime="row.createdAt"
            class="shrink-0 text-xs text-muted tabular-nums"
          >{{ when(row.createdAt) }}</time>
        </li>
      </ul>
    </UCard>

    <div
      v-if="data && data.meta.pageCount > 1"
      class="flex justify-center"
    >
      <UPagination
        v-model:page="page"
        :total="data.meta.total"
        :items-per-page="25"
      />
    </div>
  </div>
</template>
