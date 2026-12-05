<script setup lang="ts">
import type { TikTokCreatorInfo, TikTokOptions, TikTokPrivacy } from '#shared/channels/types'

/**
 * TikTok's posting rules, shown for each selected TikTok account (TikTok Content Sharing Guidelines): who is
 * posting, who can see it (no default: the creator picks), comments / Duet / Stitch (off until turned on, greyed when
 * the creator turned them off in TikTok), promotional content disclosure, and the consent line.
 */
const props = defineProps<{
  accountId: string
  username: string | null
  hasVideo: boolean
  videoSeconds: number | null
  attempted: boolean
}>()
const model = defineModel<TikTokOptions>({ required: true })
const { t } = useI18n()

const info = ref<TikTokCreatorInfo | null>(null)
const failed = ref<string | null>(null)
const loading = ref(false)

async function load() {
  loading.value = true
  failed.value = null
  try {
    info.value = await apiFetch<TikTokCreatorInfo>(`/api/app/channels/accounts/${props.accountId}/tiktok`)
  } catch (caught) {
    failed.value = extractErrorMessage(caught, t('composer.tiktok.loadFailed'))
  } finally {
    loading.value = false
  }
}
onMounted(load)

function set<K extends keyof TikTokOptions>(key: K, value: TikTokOptions[K]) {
  model.value = { ...model.value, [key]: value }
}

const privacyItems = computed(() => (info.value?.privacyOptions ?? []).map((value: TikTokPrivacy) => {
  const blocked = value === 'SELF_ONLY' && Boolean(model.value.disclose && model.value.brandedContent)
  return { value, label: blocked ? `${t(`composer.tiktok.privacyOption.${value}`)} · ${t('composer.tiktok.privateBranded')}` : t(`composer.tiktok.privacyOption.${value}`), disabled: blocked }
}))
const privacyMissing = computed(() => props.attempted && !model.value.privacy)
const tooLong = computed(() => Boolean(props.hasVideo && props.videoSeconds && info.value?.maxVideoSec && props.videoSeconds > info.value.maxVideoSec))

// Turning promotion off clears its two choices, so a later "on" starts clean.
function setDisclose(value: boolean) {
  model.value = value ? { ...model.value, disclose: true } : { ...model.value, disclose: false, yourBrand: false, brandedContent: false }
}
</script>

<template>
  <UCard>
    <div class="space-y-4">
      <div class="flex items-center gap-3">
        <PlatformIcon
          platform="tiktok"
          class="size-5"
        />
        <div class="min-w-0">
          <p class="text-sm font-semibold">
            {{ t('composer.tiktok.title') }}
          </p>
          <p class="text-xs text-muted truncate">
            {{ t('composer.tiktok.postingAs', { name: info?.nickname || (username ? `@${username}` : 'TikTok') }) }}
          </p>
        </div>
        <SmartImage
          v-if="info?.avatarUrl"
          :src="info.avatarUrl"
          :title="info.nickname"
          kind="avatar"
          class="size-8 rounded-full ml-auto shrink-0"
        />
      </div>

      <USkeleton
        v-if="loading && !info"
        class="h-24 w-full"
      />
      <UAlert
        v-else-if="failed"
        color="warning"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="failed"
        :actions="[{ label: t('composer.tiktok.retry'), color: 'warning', variant: 'outline', size: 'xs', onClick: load }]"
      />
      <template v-else-if="info">
        <UFormField
          :label="t('composer.tiktok.privacy')"
          required
          :error="privacyMissing ? t('channel.tiktok.privacyRequired') : undefined"
        >
          <USelect
            :model-value="model.privacy"
            :items="privacyItems"
            :placeholder="t('composer.tiktok.privacyPlaceholder')"
            class="w-full sm:w-72"
            @update:model-value="(value: TikTokPrivacy) => set('privacy', value)"
          />
        </UFormField>

        <div class="grid gap-3 sm:grid-cols-3">
          <USwitch
            :model-value="Boolean(model.allowComments) && !info.commentDisabled"
            :disabled="info.commentDisabled"
            :label="t('composer.tiktok.allowComments')"
            :description="info.commentDisabled ? t('composer.tiktok.offByCreator') : undefined"
            @update:model-value="(value: boolean) => set('allowComments', value)"
          />
          <template v-if="hasVideo">
            <USwitch
              :model-value="Boolean(model.allowDuet) && !info.duetDisabled"
              :disabled="info.duetDisabled"
              :label="t('composer.tiktok.allowDuet')"
              :description="info.duetDisabled ? t('composer.tiktok.offByCreator') : undefined"
              @update:model-value="(value: boolean) => set('allowDuet', value)"
            />
            <USwitch
              :model-value="Boolean(model.allowStitch) && !info.stitchDisabled"
              :disabled="info.stitchDisabled"
              :label="t('composer.tiktok.allowStitch')"
              :description="info.stitchDisabled ? t('composer.tiktok.offByCreator') : undefined"
              @update:model-value="(value: boolean) => set('allowStitch', value)"
            />
          </template>
        </div>

        <div class="space-y-3">
          <USwitch
            :model-value="Boolean(model.disclose)"
            :label="t('composer.tiktok.disclose')"
            :description="t('composer.tiktok.discloseHint')"
            @update:model-value="setDisclose"
          />
          <div
            v-if="model.disclose"
            class="space-y-3 pl-1 sm:pl-12"
          >
            <UCheckbox
              :model-value="Boolean(model.yourBrand)"
              :label="t('composer.tiktok.yourBrand')"
              :description="t('composer.tiktok.yourBrandHint')"
              @update:model-value="(value: boolean | 'indeterminate') => set('yourBrand', value === true)"
            />
            <UCheckbox
              :model-value="Boolean(model.brandedContent)"
              :label="t('composer.tiktok.brandedContent')"
              :description="t('composer.tiktok.brandedContentHint')"
              @update:model-value="(value: boolean | 'indeterminate') => set('brandedContent', value === true)"
            />
          </div>
        </div>

        <UAlert
          v-if="tooLong"
          color="error"
          variant="subtle"
          icon="i-lucide-timer"
          :title="t('composer.tiktok.tooLong', { max: info.maxVideoSec })"
        />

        <p class="text-xs text-muted">
          <i18n-t
            :keypath="model.disclose && model.brandedContent ? 'composer.tiktok.consentBranded' : 'composer.tiktok.consent'"
            scope="global"
          >
            <template #music>
              <ULink
                to="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en"
                target="_blank"
                class="text-primary"
              >{{ t('composer.tiktok.music') }}</ULink>
            </template>
            <template #policy>
              <ULink
                to="https://www.tiktok.com/legal/page/global/bc-policy/en"
                target="_blank"
                class="text-primary"
              >{{ t('composer.tiktok.policy') }}</ULink>
            </template>
          </i18n-t>
          {{ t('composer.tiktok.processing') }}
        </p>
      </template>
    </div>
  </UCard>
</template>
