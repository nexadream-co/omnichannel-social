<script setup lang="ts">
const route = useRoute()
</script>

<template>
  <BlogListing
    :key="String(route.params.slug)"
    :category="String(route.params.slug)"
  />
</template>
