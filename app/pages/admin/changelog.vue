<script setup lang="ts">
import changelog from '~~/CHANGELOG.md?raw'

/** The release notes (CHANGELOG.md, bundled at build time) for staff: what changed in each version. */
definePageMeta({ layout: 'admin' })
useHead({ title: 'Changelog' })
const version = useRuntimeConfig().public.appVersion
// The file's own "# Changelog" line duplicates the page title.
const html = markdownLite(changelog.replace(/^#\s+Changelog\s*\n/, ''))
</script>

<template>
  <div class="max-w-4xl">
    <CommandBar
      title="Changelog"
      :description="`Versi yang berjalan: v${version}. Setiap rilis mencatat perubahannya di CHANGELOG.md.`"
    />
    <UCard>
      <!-- Escaped by markdownLite -->
      <!-- eslint-disable vue/no-v-html -->
      <div
        class="changelog prose prose-sm prose-neutral dark:prose-invert max-w-none"
        v-html="html"
      />
      <!-- eslint-enable vue/no-v-html -->
    </UCard>
  </div>
</template>
