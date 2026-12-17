// SEO-теги страницы: заголовок вкладки, описание и те же тексты для соцсетей.
// Общие теги (og:type, og:site_name, og:image, twitter:card) ставятся один раз
// в app.vue, здесь — то, что у каждой страницы своё
export function usePageSeo({ title, description }) {
  useSeoMeta({
    title,
    description,
    ogTitle: title,
    ogDescription: description,
    twitterTitle: title,
    twitterDescription: description
  })
}
