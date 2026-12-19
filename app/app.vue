<script setup>
// Общие для всех страниц теги: заголовок вкладки по умолчанию, описание,
// карточка для соцсетей, фавиконка и канонический адрес. Страницы переопределяют
// заголовок и описание через usePageSeo (app/composables/usePageSeo.js)
const SITE_NAME = 'Трекаем'
const SITE_TITLE = `${SITE_NAME} — треки и фото на карте`
const SITE_DESCRIPTION =
  'Карта GPX-треков горных походов: профиль высоты, 3D-вид, фото с привязкой к маршруту и оценка калорий.'

// Абсолютные ссылки (canonical, og:image) собираем от адреса, по которому открыта
// страница: на сервере это адрес запроса, на клиенте — адресная строка
const origin = useRequestURL().origin
const route = useRoute()
const canonicalUrl = computed(() => `${origin}${route.path}`)
const ogImageUrl = `${origin}/og-image.png`

useHead({
  htmlAttrs: { lang: 'ru' },
  title: SITE_TITLE,
  link: computed(() => [
    { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
    { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
    { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' },
    // У страницы виджета свой robots noindex — канонический адрес ей не нужен.
    // Публичный профиль ставит canonical сам: username в адресе всегда в нижнем регистре
    ...(route.path.startsWith('/embed/') ||
    route.path.startsWith('/u/') ||
    route.path.startsWith('/track/')
      ? []
      : [{ rel: 'canonical', href: canonicalUrl.value }])
  ]),
  meta: [
    { name: 'theme-color', content: '#14243A' },
    { name: 'keywords', content: 'GPX, треки, горные походы, карта, профиль высоты, фото, 3D' }
  ]
})

useSeoMeta({
  description: SITE_DESCRIPTION,
  ogType: 'website',
  ogSiteName: SITE_NAME,
  ogLocale: 'ru_RU',
  ogTitle: SITE_TITLE,
  ogDescription: SITE_DESCRIPTION,
  ogUrl: () => canonicalUrl.value,
  ogImage: ogImageUrl,
  ogImageAlt: SITE_NAME,
  twitterCard: 'summary_large_image',
  twitterTitle: SITE_TITLE,
  twitterDescription: SITE_DESCRIPTION,
  twitterImage: ogImageUrl
})
</script>

<template>
  <div>
    <NuxtRouteAnnouncer />
    <NuxtPage />
    <ToastHost />
  </div>
</template>

<style>
/* Общий сброс на всё приложение. Nuxt подключает стили постранично, поэтому
   `:global(html), :global(body)` в отдельной странице действует только тогда,
   когда эта страница уже загружена, — а в проде на остальных страницах оставался
   заводской отступ в 8px. Место для таких правил — здесь: этот файл грузится
   всегда. Раскладки страниц (карта, iframe виджета) держат свою высоту и
   overflow на собственных элементах, а не на body; единственное исключение —
   страница карты, она помечает body классом map-page (см. ниже) */
html,
body {
  margin: 0;
}

/* Страница карты (app/pages/map.vue) — полноэкранное приложение: её тело не
   прокручивается, чтобы у страницы не было внешней полосы прокрутки. Класс
   вешается через useHead только на /map; на узких экранах вместо body
   прокручивается сама колонка .page */
body.map-page {
  overflow: hidden;
}

/* Тонкий серый скроллбар в палитре сайта: полоса прозрачная, ползунок —
   приглушённый --stone, чтобы читался и на светлых панелях, и на ночных блоках.
   Chromium/Safari берут правила из псевдоэлементов, а стандартные
   scrollbar-width/color в Chromium 121+ отключают их, поэтому стандартные
   свойства отдаём только браузерам без WebKit-псевдоэлементов (Firefox) */
*::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

*::-webkit-scrollbar-track,
*::-webkit-scrollbar-corner {
  background: transparent;
}

*::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: color-mix(in srgb, var(--stone) 55%, transparent);
}

*::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--stone) 80%, transparent);
}

@supports not selector(::-webkit-scrollbar) {
  * {
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--stone) 55%, transparent) transparent;
  }
}
</style>
