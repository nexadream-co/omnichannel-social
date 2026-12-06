<script setup lang="ts">
import { CONNECTION_EVENT_KINDS } from '#shared/channels/connection-events'
import { PLATFORMS } from '#shared/channels/types'
import type { TableColumn } from '@nuxt/ui'

type Range = 'today' | '7d' | '30d'
type Counts = Record<string, number>
interface PlatformRow {
  platform: string
  available: boolean
  active: number
  needsReauth: number
  disabled: number
  expiringSoon: number
  workspaces: number
  changes: Counts
  successRate: number | null
}
interface Overview {
  expiringDays: number
  platforms: PlatformRow[]
  totals: { active: number, needsReauth: number, expiringSoon: number, changes: Counts, successRate: number | null }
  reasons: { kind: string, reason: string | null, n: number }[]
}
interface EventRow {
  id: string
  workspaceId: string
  workspaceName: string
  socialAccountId: string | null
  platform: string
  username: string | null
  kind: string
  actor: string
  reason: string | null
  createdAt: string
  accountStatus: string | null
}

definePageMeta({ layout: 'admin' })
useHead({ title: 'Pelacakan koneksi' })
const route = useRoute()
const router = useRouter()

const RANGES = [{ value: 'today', label: 'Hari ini' }, { value: '7d', label: '7 hari' }, { value: '30d', label: '30 hari' }]
const range = ref<Range>('7d')
const overview = ref<Overview | null>(null)
const overviewFailed = ref(false)
async function loadOverview() {
  overviewFailed.value = false
  try {
    overview.value = await apiFetch<Overview>('/api/admin/social-connections', { query: { range: range.value } })
  } catch {
    overviewFailed.value = true
  }
}

const platform = ref('all')
const kind = ref('all')
const accountId = ref(typeof route.query.account === 'string' ? route.query.account : '')
const filters = computed(() => ({ range: accountId.value ? 'all' : range.value, platform: platform.value, kind: kind.value, socialAccountId: accountId.value }))
const list = useServerList<EventRow>('/api/admin/social-connections/events', { filters, limit: 25 })

onMounted(() => Promise.all([loadOverview(), list.refresh()]))
watch(range, loadOverview)

function showAccount(id: string) {
  accountId.value = id
  router.replace({ query: { account: id } })
}
function clearAccount() {
  accountId.value = ''
  router.replace({ query: {} })
}
function showPlatform(value: string, eventKind = 'all') {
  platform.value = value
  kind.value = eventKind
}

const t = computed(() => overview.value?.totals)
const newConnections = (c: Counts) => (c.connected ?? 0) + (c.reconnected ?? 0)
const lost = (c: Counts) => (c.disconnected ?? 0) + (c.needs_reauth ?? 0) + (c.revoked_by_platform ?? 0)
const rateLabel = (rate: number | null) => (rate === null ? '—' : `${rate}%`)
const rateClass = (rate: number | null) => (rate === null ? 'text-muted' : rate < 60 ? 'text-error font-medium' : rate < 85 ? 'text-warning font-medium' : 'text-default')
const rangeLabel = computed(() => RANGES.find(r => r.value === range.value)!.label.toLowerCase())

const failureReasons = computed(() => (overview.value?.reasons ?? []).filter(r => r.kind === 'connect_failed'))
const dropReasons = computed(() => (overview.value?.reasons ?? []).filter(r => r.kind !== 'connect_failed'))
const reasonLabel = (reason: string | null) => (reason ? CONNECTION_REASON[reason] ?? reason : 'Tanpa keterangan')
// A disconnect has no reason of its own: its kind is the reason.
const dropLabel = (r: { kind: string, reason: string | null }) => (r.reason ? reasonLabel(r.reason) : statusOf(CONNECTION_EVENT, r.kind).label)
const share = (n: number, rows: { n: number }[]) => Math.round((n / Math.max(1, rows.reduce((sum, r) => sum + r.n, 0))) * 100)

const platformColumns: TableColumn<PlatformRow>[] = [
  { accessorKey: 'platform', header: 'Platform' },
  { accessorKey: 'active', header: 'Terhubung' },
  { accessorKey: 'needsReauth', header: 'Perlu dihubungkan ulang' },
  { accessorKey: 'expiringSoon', header: 'Token hampir habis' },
  { id: 'new', header: 'Koneksi baru' },
  { id: 'failed', header: 'Gagal' },
  { accessorKey: 'successRate', header: 'Berhasil' },
  { id: 'lost', header: 'Lepas' }
]
const eventColumns: TableColumn<EventRow>[] = [
  { accessorKey: 'createdAt', header: 'Waktu' },
  { accessorKey: 'username', header: 'Akun' },
  { accessorKey: 'workspaceName', header: 'Ruang kerja' },
  { accessorKey: 'kind', header: 'Kejadian' },
  { accessorKey: 'reason', header: 'Alasan' },
  { accessorKey: 'actor', header: 'Oleh' }
]
</script>

<template>
  <div class="space-y-6">
    <CommandBar
      title="Pelacakan koneksi"
      description="Akun yang terhubung per platform, percobaan yang gagal, dan akun yang lepas beserta alasannya."
    >
      <USelect
        v-model="range"
        :items="RANGES"
        class="w-32"
        aria-label="Rentang waktu"
      />
    </CommandBar>

    <div
      v-if="overviewFailed"
      class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-error/40 p-4 text-sm"
    >
      <span class="text-error">Ringkasan koneksi gagal dimuat.</span>
      <UButton
        size="xs"
        color="neutral"
        variant="outline"
        icon="i-lucide-rotate-cw"
        label="Muat ulang"
        @click="loadOverview"
      />
    </div>
    <div
      v-else-if="!overview || !t"
      class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <USkeleton
        v-for="n in 4"
        :key="n"
        class="h-24 w-full"
      />
    </div>
    <template v-else>
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <UCard>
          <p class="text-sm text-muted">
            Akun terhubung
          </p>
          <p class="text-2xl font-semibold text-highlighted tabular-nums">
            {{ t.active }}
          </p>
          <p class="text-xs text-muted">
            <NuxtLink
              to="/admin/social-accounts"
              :class="t.needsReauth ? 'text-warning font-medium' : ''"
            >{{ t.needsReauth }} perlu dihubungkan ulang</NuxtLink>
            · {{ t.expiringSoon }} token habis ≤ {{ overview.expiringDays }} hari
          </p>
        </UCard>
        <UCard>
          <p class="text-sm text-muted">
            Koneksi baru · {{ rangeLabel }}
          </p>
          <p class="text-2xl font-semibold text-highlighted tabular-nums">
            {{ newConnections(t.changes) }}
          </p>
          <p class="text-xs text-muted">
            {{ t.changes.connected }} akun baru · {{ t.changes.reconnected }} dihubungkan ulang
          </p>
        </UCard>
        <UCard>
          <p class="text-sm text-muted">
            Percobaan berhasil · {{ rangeLabel }}
          </p>
          <p
            class="text-2xl font-semibold tabular-nums"
            :class="t.successRate === null ? 'text-muted' : rateClass(t.successRate)"
          >
            {{ rateLabel(t.successRate) }}
          </p>
          <button
            type="button"
            class="text-xs text-muted hover:text-primary"
            @click="showPlatform('all', 'connect_failed')"
          >
            {{ t.changes.connect_failed }} gagal terhubung
          </button>
        </UCard>
        <UCard>
          <p class="text-sm text-muted">
            Akun lepas · {{ rangeLabel }}
          </p>
          <p class="text-2xl font-semibold text-highlighted tabular-nums">
            {{ lost(t.changes) }}
          </p>
          <p class="text-xs text-muted">
            {{ t.changes.disconnected }} diputus · {{ t.changes.needs_reauth }} perlu dihubungkan ulang · {{ t.changes.revoked_by_platform }} dicabut
          </p>
        </UCard>
      </div>

      <UCard :ui="{ body: 'p-0 sm:p-0' }">
        <template #header>
          <p class="font-semibold text-highlighted">
            Per platform
          </p>
          <p class="text-xs text-muted">
            Angka "Terhubung" adalah kondisi sekarang; kolom lain dihitung dalam {{ rangeLabel }} terakhir. Pilih platform untuk melihat riwayatnya.
          </p>
        </template>
        <AdminTable
          :data="overview.platforms"
          :columns="platformColumns"
          empty="Belum ada platform."
        >
          <template #platform-cell="{ row }">
            <button
              type="button"
              class="inline-flex items-center gap-2 font-medium text-highlighted hover:text-primary"
              @click="showPlatform(row.original.platform)"
            >
              {{ PLATFORM_LABEL[row.original.platform] }}
              <UBadge
                v-if="!row.original.available"
                size="sm"
                color="neutral"
                variant="subtle"
                label="Belum diatur"
              />
            </button>
          </template>
          <template #active-cell="{ row }">
            <span class="tabular-nums">{{ row.original.active }}</span>
            <span class="text-xs text-muted"> · {{ row.original.workspaces }} ruang kerja</span>
          </template>
          <template #needsReauth-cell="{ row }">
            <span
              class="tabular-nums"
              :class="row.original.needsReauth ? 'text-warning font-medium' : 'text-muted'"
            >{{ row.original.needsReauth }}</span>
          </template>
          <template #expiringSoon-cell="{ row }">
            <span
              class="tabular-nums"
              :class="row.original.expiringSoon ? 'text-default' : 'text-muted'"
            >{{ row.original.expiringSoon }}</span>
          </template>
          <template #new-cell="{ row }">
            <span class="tabular-nums">{{ newConnections(row.original.changes) }}</span>
          </template>
          <template #failed-cell="{ row }">
            <button
              type="button"
              class="tabular-nums hover:text-primary"
              :class="row.original.changes.connect_failed ? 'text-error font-medium' : 'text-muted'"
              @click="showPlatform(row.original.platform, 'connect_failed')"
            >
              {{ row.original.changes.connect_failed }}
            </button>
          </template>
          <template #successRate-cell="{ row }">
            <span
              class="tabular-nums"
              :class="rateClass(row.original.successRate)"
            >{{ rateLabel(row.original.successRate) }}</span>
          </template>
          <template #lost-cell="{ row }">
            <span
              class="tabular-nums"
              :class="lost(row.original.changes) ? 'text-default' : 'text-muted'"
            >{{ lost(row.original.changes) }}</span>
          </template>
        </AdminTable>
      </UCard>

      <div class="grid gap-4 lg:grid-cols-2">
        <UCard
          v-for="block in [
            { title: 'Kenapa gagal terhubung', rows: failureReasons, empty: 'Tidak ada percobaan yang gagal.' },
            { title: 'Kenapa akun lepas', rows: dropReasons, empty: 'Tidak ada akun yang lepas.' }
          ]"
          :key="block.title"
        >
          <template #header>
            <p class="font-semibold text-highlighted">
              {{ block.title }}
            </p>
            <p class="text-xs text-muted">
              {{ RANGES.find(r => r.value === range)!.label }} terakhir
            </p>
          </template>
          <p
            v-if="!block.rows.length"
            class="text-sm text-muted"
          >
            {{ block.empty }}
          </p>
          <ul
            v-else
            class="space-y-3"
          >
            <li
              v-for="r in block.rows"
              :key="`${r.kind}:${r.reason}`"
              class="space-y-1"
            >
              <div class="flex items-baseline justify-between gap-3 text-sm">
                <span class="text-default">
                  {{ r.kind === 'connect_failed' ? reasonLabel(r.reason) : dropLabel(r) }}
                  <span
                    v-if="r.kind !== 'connect_failed' && r.reason"
                    class="text-xs text-muted"
                  >· {{ statusOf(CONNECTION_EVENT, r.kind).label }}</span>
                </span>
                <span class="tabular-nums text-highlighted font-medium">{{ r.n }}</span>
              </div>
              <div class="h-1.5 rounded-full bg-elevated overflow-hidden">
                <div
                  class="h-full rounded-full"
                  :class="r.kind === 'connect_failed' ? 'bg-error' : 'bg-warning'"
                  :style="{ width: `${share(r.n, block.rows)}%` }"
                />
              </div>
            </li>
          </ul>
        </UCard>
      </div>
    </template>

    <div class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="font-semibold text-highlighted">
          Riwayat koneksi
        </p>
        <UBadge
          v-if="accountId"
          color="primary"
          variant="subtle"
          class="gap-1"
        >
          Satu akun, semua waktu
          <UButton
            size="xs"
            color="primary"
            variant="link"
            icon="i-lucide-x"
            aria-label="Tampilkan semua akun"
            class="p-0"
            @click="clearAccount"
          />
        </UBadge>
      </div>
      <div class="flex flex-wrap gap-3">
        <UInput
          v-model="list.search.value"
          icon="i-lucide-search"
          placeholder="Cari username atau ruang kerja"
          class="flex-1 min-w-56"
        />
        <USelect
          v-model="platform"
          :items="[{ value: 'all', label: 'Semua platform' }, ...PLATFORMS.map(value => ({ value, label: PLATFORM_LABEL[value] }))]"
          class="w-40"
        />
        <USelect
          v-model="kind"
          :items="[{ value: 'all', label: 'Semua kejadian' }, ...CONNECTION_EVENT_KINDS.map(value => ({ value, label: statusOf(CONNECTION_EVENT, value).label }))]"
          class="w-52"
        />
      </div>
      <UCard :ui="{ body: 'p-0 sm:p-0' }">
        <AdminTable
          :data="list.items.value"
          :columns="eventColumns"
          :loading="list.status.value === 'loading'"
          :empty="list.status.value === 'error' ? 'Riwayat gagal dimuat. Muat ulang halaman.' : 'Belum ada kejadian di rentang ini.'"
        >
          <template #createdAt-cell="{ row }">
            <span class="text-xs whitespace-nowrap">{{ formatDateTime(row.original.createdAt) }}</span>
          </template>
          <template #username-cell="{ row }">
            <div class="flex flex-col items-start">
              <button
                v-if="row.original.socialAccountId && row.original.socialAccountId !== accountId"
                type="button"
                class="text-left text-highlighted hover:text-primary"
                title="Lihat riwayat akun ini"
                @click="showAccount(row.original.socialAccountId)"
              >
                {{ row.original.username ?? 'Tanpa nama' }}
              </button>
              <span
                v-else
                class="text-highlighted"
              >{{ row.original.username ?? (row.original.kind === 'connect_failed' ? 'Belum terhubung' : 'Tanpa nama') }}</span>
              <span class="text-xs text-muted">{{ PLATFORM_LABEL[row.original.platform] }}</span>
            </div>
          </template>
          <template #workspaceName-cell="{ row }">
            <NuxtLink
              :to="`/admin/workspaces/${row.original.workspaceId}`"
              class="hover:text-primary"
            >
              {{ row.original.workspaceName }}
            </NuxtLink>
          </template>
          <template #kind-cell="{ row }">
            <UBadge
              size="sm"
              variant="subtle"
              :color="statusOf(CONNECTION_EVENT, row.original.kind).color"
              :label="statusOf(CONNECTION_EVENT, row.original.kind).label"
            />
          </template>
          <template #reason-cell="{ row }">
            <span class="text-xs text-muted">{{ row.original.reason ? reasonLabel(row.original.reason) : '—' }}</span>
          </template>
          <template #actor-cell="{ row }">
            <span class="text-xs text-muted">{{ CONNECTION_ACTOR[row.original.actor] ?? row.original.actor }}</span>
          </template>
        </AdminTable>
      </UCard>
      <div
        v-if="list.pageCount.value > 1"
        class="flex justify-center"
      >
        <UPagination
          v-model:page="list.page.value"
          :total="list.total.value"
          :items-per-page="list.limit.value"
        />
      </div>
    </div>
  </div>
</template>
