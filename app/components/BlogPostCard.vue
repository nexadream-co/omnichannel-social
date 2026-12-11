<script setup lang="ts">
export interface BlogCard {
  slug: string
  title: string
  excerpt: string
  coverImageUrl: string | null
  coverImageAlt: string | null
  publishedAt: string | null
  readingMinutes: number
  category: { slug: string, name: string } | null
}

defineProps<{ post: BlogCard, featured?: boolean }>()
const { t, locale } = useI18n()
const localePath = useLocalePath()
</script>

<template>
  <article
    class="group relative flex flex-col overflow-hidden rounded-2xl bg-(--landing-card) ring-1 ring-(--landing-hairline) transition-shadow hover:shadow-lg"
    :class="featured && 'md:flex-row'"
  >
    <div
      class="relative overflow-hidden bg-elevated"
      :class="featured ? 'aspect-[1200/630] md:aspect-auto md:w-3/5 shrink-0' : 'aspect-[1200/630]'"
    >
      <img
        v-if="post.coverImageUrl"
        :src="post.coverImageUrl"
        :alt="post.coverImageAlt || ''"
        :loading="featured ? 'eager' : 'lazy'"
        decoding="async"
        class="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
      >
      <div
        v-else
        class="size-full grid place-items-center text-dimmed"
      >
        <BrandMark class="size-10 opacity-40" />
      </div>
    </div>
    <div
      class="flex flex-1 flex-col gap-2 p-5"
      :class="featured && 'md:p-8 md:justify-center'"
    >
      <NuxtLink
        v-if="post.category"
        :to="localePath(`/blog/kategori/${post.category.slug}`)"
        class="relative z-10 self-start text-xs font-semibold uppercase tracking-wide text-primary hover:underline"
      >
        {{ post.category.name }}
      </NuxtLink>
      <component
        :is="featured ? 'h2' : 'h3'"
        class="font-bold text-highlighted leading-snug"
        :class="featured ? 'text-2xl md:text-3xl' : 'text-lg'"
      >
        <NuxtLink
          :to="localePath(`/blog/${post.slug}`)"
          class="after:absolute after:inset-0"
        >
          {{ post.title }}
        </NuxtLink>
      </component>
      <p
        class="text-muted text-sm"
        :class="featured ? 'line-clamp-4 md:text-base' : 'line-clamp-3'"
      >
        {{ post.excerpt }}
      </p>
      <p class="mt-auto pt-2 text-xs text-dimmed">
        <time
          v-if="post.publishedAt"
          :datetime="post.publishedAt"
        >{{ formatDate(post.publishedAt, { locale }) }}</time>
        · {{ t('blog.readMinutes', { n: post.readingMinutes }) }}
      </p>
    </div>
  </article>
</template>
