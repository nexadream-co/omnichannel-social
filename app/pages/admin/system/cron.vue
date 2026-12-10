<script setup lang="ts">
import { describeCron } from '#shared/utils/cron-jobs'

interface LastRun { id: string, status: string, attempts: number, error: string | null, startedAt: string | null, finishedAt: string | null }
interface CronJob { name: string, label: string, description: string | null, cron: string, cronText: string, tz: string, enabled: boolean, lastSlot: string | null, nextRunAt: string | null, lastRun: LastRun | null }
interface Overview { tick: { url: string, secretSet: boolean, lastBeatAt: string | null, healthy: boolean }, items: CronJob[] }
interface Run { id: string, status: string, attempts: number, error: string | null, manual: boolean, createdAt: string, startedAt: string | null, finishedAt: string | null, durationMs: number | null }

definePageMeta({ layout: 'admin' })
useHead({ title: 'Cron job' })
const toast = useToast()
const auth = useStaffAuth()
const canWrite = computed(() => auth.hasPermission('settings.write'))

const data = ref<Overview | null>(null)
async function load() {
  data.value = await apiFetch<Overview>('/api/admin/system/cron')
}
onMounted(load)

const STATUS: Record<string, { label: string, color: 'success' | 'warning' | 'error' | 'neutral' | 'info' }> = {
  queued: { label: 'Menunggu', color: 'neutral' },
  running: { label: 'Berjalan', color: 'info' },
  done: { label: 'Berhasil', color: 'success' },
  dead: { label: 'Gagal', color: 'error' }
}
const statusOf = (s: string) => STATUS[s] ?? { label: s, color: 'neutral' as const }

const busy = ref<string | null>(null)
async function run(job: CronJob) {
  busy.value = job.name
  try {
    await apiFetch(`/api/admin/system/jobs/${job.name}/run`, { method: 'POST' })
    toast.add({ title: `${job.label} dijalankan.`, color: 'success' })
    setTimeout(load, 1500)
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Gagal menjalankan.'), color: 'error' })
  } finally {
    busy.value = null
  }
}
async function toggle(job: CronJob, enabled: boolean) {
  busy.value = job.name
  try {
    await apiFetch(`/api/admin/system/cron/${job.name}`, { method: 'PATCH', body: { enabled } })
    toast.add({ title: enabled ? `${job.label} diaktifkan.` : `${job.label} dimatikan.`, color: 'success' })
    await load()
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Gagal menyimpan.'), color: 'error' })
  } finally {
    busy.value = null
  }
}

// Edit the time
const editing = ref<CronJob | null>(null)
const editOpen = ref(false)
const cronInput = ref('')
const saving = ref(false)
const preview = computed(() => describeCron(cronInput.value))
function edit(job: CronJob) {
  editing.value = job
  cronInput.value = job.cron
  editOpen.value = true
}
async function save() {
  if (!editing.value) return
  saving.value = true
  try {
    await apiFetch(`/api/admin/system/cron/${editing.value.name}`, { method: 'PATCH', body: { cron: cronInput.value } })
    toast.add({ title: 'Jadwal disimpan.', color: 'success' })
    editOpen.value = false
    await load()
  } catch (caught) {
    toast.add({ title: extractErrorMessage(caught, 'Gagal menyimpan.'), color: 'error' })
  } finally {
    saving.value = false
  }
}

// History
const historyOf = ref<CronJob | null>(null)
const historyOpen = ref(false)
const runs = ref<Run[] | null>(null)
async function history(job: CronJob) {
  historyOf.value = job
  runs.value = null
  historyOpen.value = true
  runs.value = (await apiFetch<{ items: Run[] }>(`/api/admin/system/cron/${job.name}/runs`)).items
}

const ago = (iso: string) => {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  return s < 120 ? `${s} detik lalu` : s < 7200 ? `${Math.round(s / 60)} menit lalu` : formatDateTime(iso)
}
const duration = (ms: number | null) => ms === null ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} dtk`
const curl = computed(() => data.value ? `curl -fsS -H "Authorization: Bearer $CRON_SECRET" ${data.value.tick.url}` : '')
</script>

<template>
  <div class="space-y-6">
    <CommandBar
      title="Cron job"
      description="Pekerjaan terjadwal: kapan jalan, kapan berikutnya, dan hasil terakhirnya."
    >
      <UButton
        icon="i-lucide-refresh-cw"
        color="neutral"
        variant="outline"
        label="Muat ulang"
        @click="load"
      />
    </CommandBar>

    <USkeleton
      v-if="!data"
      class="h-96 w-full"
    />
    <template v-else>
      <UCard>
        <div class="flex flex-col gap-4 lg:flex-row lg:items-start">
          <div class="flex items-start gap-3 lg:w-72 shrink-0">
            <span
              class="mt-1.5 size-2.5 shrink-0 rounded-full"
              :class="data.tick.healthy ? 'bg-success' : 'bg-error'"
            />
            <div>
              <p class="font-semibold text-highlighted">
                {{ data.tick.healthy ? 'Tick berjalan' : 'Tick tidak berjalan' }}
              </p>
              <p class="text-sm text-muted">
                {{ data.tick.lastBeatAt ? `Terakhir dipanggil ${ago(data.tick.lastBeatAt)}.` : 'Belum pernah dipanggil.' }}
                Semua jadwal di bawah hanya jalan kalau tick dipanggil tiap menit.
              </p>
            </div>
          </div>
          <div class="min-w-0 flex-1 space-y-2">
            <p class="text-sm text-muted">
              Pasang satu cron per menit di host (cron VPS, Cloud Scheduler, Vercel Cron, dll.) yang memanggil:
            </p>
            <div class="flex items-center gap-2 rounded-md bg-elevated px-3 py-2">
              <code class="min-w-0 flex-1 truncate text-xs">{{ curl }}</code>
              <CopyButton
                :text="curl"
                label="Salin"
              />
            </div>
            <p
              v-if="!data.tick.secretSet"
              class="text-sm text-warning"
            >
              CRON_SECRET belum diisi di env, jadi tick menolak semua panggilan.
            </p>
          </div>
        </div>
      </UCard>

      <UCard :ui="{ body: 'p-0 sm:p-0' }">
        <ul class="divide-y divide-default">
          <li
            v-for="job in data.items"
            :key="job.name"
            class="flex flex-col gap-3 px-4 py-3.5 lg:flex-row lg:items-center"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <p class="font-medium text-highlighted">
                  {{ job.label }}
                </p>
                <code class="text-xs text-muted">{{ job.name }}</code>
              </div>
              <p
                v-if="job.description"
                class="text-sm text-muted"
              >
                {{ job.description }}
              </p>
            </div>
            <dl class="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3 lg:w-[34rem] lg:shrink-0">
              <div>
                <dt class="text-xs text-muted">
                  Jadwal
                </dt>
                <dd :title="`${job.cron} (${job.tz})`">
                  {{ job.cronText }}
                </dd>
              </div>
              <div>
                <dt class="text-xs text-muted">
                  Berikutnya
                </dt>
                <dd>{{ job.nextRunAt ? formatDateTime(job.nextRunAt) : 'Mati' }}</dd>
              </div>
              <div>
                <dt class="text-xs text-muted">
                  Terakhir
                </dt>
                <dd class="flex items-center gap-1.5">
                  <template v-if="job.lastRun">
                    <UBadge
                      size="sm"
                      variant="subtle"
                      :color="statusOf(job.lastRun.status).color"
                      :label="statusOf(job.lastRun.status).label"
                    />
                    <span
                      v-if="job.lastSlot"
                      class="truncate text-xs text-muted"
                    >{{ ago(job.lastSlot) }}</span>
                  </template>
                  <span
                    v-else
                    class="text-muted"
                  >—</span>
                </dd>
              </div>
            </dl>
            <div class="flex items-center gap-1 lg:justify-end">
              <USwitch
                :model-value="job.enabled"
                :disabled="!canWrite || busy === job.name"
                :aria-label="job.enabled ? `Matikan ${job.label}` : `Aktifkan ${job.label}`"
                @update:model-value="toggle(job, $event)"
              />
              <UButton
                v-if="canWrite"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-play"
                aria-label="Jalankan sekarang"
                :loading="busy === job.name"
                @click="run(job)"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-history"
                aria-label="Riwayat"
                @click="history(job)"
              />
              <UButton
                v-if="canWrite"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-pencil"
                aria-label="Ubah jadwal"
                @click="edit(job)"
              />
            </div>
          </li>
        </ul>
      </UCard>
    </template>

    <FormSlideover
      v-model:open="editOpen"
      :title="editing ? `Ubah jadwal: ${editing.label}` : 'Ubah jadwal'"
      :description="editing ? `Zona waktu ${editing.tz}.` : undefined"
      :loading="saving"
      @submit="save"
    >
      <UFormField
        label="Ekspresi cron"
        help="menit jam tanggal bulan hari. Contoh: 0 7 * * * (setiap hari 07.00), 17 * * * * (setiap jam menit ke-17)."
      >
        <UInput
          v-model="cronInput"
          class="w-full font-mono"
        />
      </UFormField>
      <p class="mt-3 text-sm text-muted">
        Artinya: <span class="font-medium text-highlighted">{{ preview }}</span>
      </p>
    </FormSlideover>

    <USlideover
      v-model:open="historyOpen"
      :title="historyOf ? `Riwayat: ${historyOf.label}` : 'Riwayat'"
      description="20 run terakhir, termasuk yang dijalankan manual."
    >
      <template #body>
        <USkeleton
          v-if="!runs"
          class="h-40 w-full"
        />
        <p
          v-else-if="!runs.length"
          class="text-sm text-muted"
        >
          Belum pernah jalan.
        </p>
        <ul
          v-else
          class="divide-y divide-default text-sm"
        >
          <li
            v-for="r in runs"
            :key="r.id"
            class="py-2.5 space-y-1"
          >
            <div class="flex items-center gap-2">
              <UBadge
                size="sm"
                variant="subtle"
                :color="statusOf(r.status).color"
                :label="statusOf(r.status).label"
              />
              <span>{{ formatDateTime(r.createdAt) }}</span>
              <span
                v-if="r.manual"
                class="text-xs text-muted"
              >manual</span>
              <span class="ml-auto text-xs text-muted tabular-nums">{{ duration(r.durationMs) }}</span>
            </div>
            <p
              v-if="r.error"
              class="text-xs text-error break-all line-clamp-3"
            >
              {{ r.error }}
            </p>
          </li>
        </ul>
      </template>
    </USlideover>
  </div>
</template>
