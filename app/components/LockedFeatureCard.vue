<script setup lang="ts">
/** A plan-gated page the creator can open anyway: what the feature does, and the way to unlock it (docs/blueprint/04 §2.2). */
defineProps<{ title: string, body: string, points?: { icon: string, text: string }[] }>()
const { t } = useI18n()
const localePath = useLocalePath()
const auth = useCreatorAuth()
</script>

<template>
  <UCard class="text-center">
    <UIcon
      name="i-lucide-lock"
      class="size-8 text-muted mx-auto"
    />
    <p class="font-semibold text-highlighted mt-3">
      {{ title }}
    </p>
    <p class="text-sm text-muted mt-1">
      {{ body }}
    </p>
    <ul
      v-if="points?.length"
      class="mt-4 space-y-2 text-left max-w-sm mx-auto"
    >
      <li
        v-for="point in points"
        :key="point.text"
        class="flex items-start gap-2 rounded-md bg-elevated/70 px-3 py-2 text-sm"
      >
        <UIcon
          :name="point.icon"
          class="size-4 text-primary shrink-0 mt-0.5"
        />
        <span class="text-default">{{ point.text }}</span>
      </li>
    </ul>
    <UButton
      v-if="auth.hasAbility('billing.manage')"
      :to="localePath('/app/billing')"
      :label="t('team.seePlans')"
      class="mt-4"
    />
    <p
      v-else
      class="mt-4 text-sm text-muted"
    >
      {{ t('lockedFeature.askOwner') }}
    </p>
  </UCard>
</template>
