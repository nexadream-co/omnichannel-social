import type { MaybeRefOrGetter } from 'vue'

/**
 * Title and description of a public page, mirrored into the Open Graph and X (Twitter) cards so a shared link shows
 * the same words as the search result. Site-wide tags (site name, share image, canonical, hreflang) come from
 * layouts/default.vue.
 */
export function usePageSeo(input: { title: MaybeRefOrGetter<string | null | undefined>, description?: MaybeRefOrGetter<string | null | undefined>, robots?: string }) {
  const title = () => toValue(input.title) || undefined
  const description = () => toValue(input.description) || undefined
  useSeoMeta({
    title,
    description,
    ogTitle: title,
    ogDescription: description,
    twitterTitle: title,
    twitterDescription: description,
    ...(input.robots ? { robots: input.robots } : {})
  })
}
