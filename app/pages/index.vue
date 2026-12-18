<script setup>
// Главная страница — лендинг Трекаем.ру. Карта приложения осталась прежней
// и открывается по адресу /map (app/pages/map.vue)
const TITLE = 'Трекаем.ру: поход целиком на одной карте'
const DESCRIPTION =
  'Трекаем.ру — социальная сеть для походников. Трек, фото и рассказ собираются в один поход на общей карте.'

const route = useRoute()

// Старые ссылки на карту с параметрами (?track=, ?user=, ?mode=) ведут на /map:
// так открытый трек по прежнему адресу не потеряется после переноса карты
if (route.query.track || route.query.user || route.query.mode) {
  await navigateTo({ path: '/map', query: route.query }, { replace: true })
}

// Залогиненному пользователю лендинг не нужен: его рабочая страница — карта.
// Проверка сессии та же, что в AuthBar и на странице входа (общий ключ кэша)
const { data: session } = await useFetch('/api/auth/me', { key: 'auth-session' })

if (session.value?.user) {
  await navigateTo('/map', { replace: true })
}

const origin = useRequestURL().origin
const ogImageUrl = `${origin}/og-image.png`

useHead({
  title: TITLE,
  link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }]
})

useSeoMeta({
  description: DESCRIPTION,
  ogType: 'website',
  ogSiteName: 'Трекаем.ру',
  ogLocale: 'ru_RU',
  ogTitle: TITLE,
  ogDescription: DESCRIPTION,
  ogUrl: `${origin}${route.path}`,
  ogImage: ogImageUrl,
  ogImageAlt: 'Трекаем.ру — походы на карте',
  twitterCard: 'summary_large_image',
  twitterTitle: TITLE,
  twitterDescription: DESCRIPTION,
  twitterImage: ogImageUrl
})

// Появление блоков при прокрутке: элементы с классом .rv получают .in, когда
// попадают в окно. Обработчик из прототипа (design/landing/app.js) переписан на Vue:
// классы расставлены в разметке секций, наблюдатель один на всю страницу
const root = ref(null)
let revealObserver = null

onMounted(() => {
  const items = root.value ? Array.from(root.value.querySelectorAll('.rv')) : []
  const reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  // При отключённой анимации блоки показываем сразу, без ожидания прокрутки
  if (reduceMotion || typeof IntersectionObserver === 'undefined') {
    items.forEach((el) => el.classList.add('in'))

    return
  }

  revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return

        entry.target.classList.add('in')
        revealObserver.unobserve(entry.target)
      })
    },
    { threshold: 0.1 }
  )

  items.forEach((el) => revealObserver.observe(el))
})

onBeforeUnmount(() => {
  revealObserver?.disconnect()
})
</script>

<template>
  <div id="top" ref="root" class="landing-page">
    <LandingHero />
    <main>
      <LandingProblem />
      <LandingWhy />
      <LandingHowItWorks />
      <LandingAppShowcase />
      <LandingCompare />
    </main>
    <LandingSiteFooter />
  </div>
</template>

<style>
/* Якоря лендинга не заезжают под фиксированную шапку */
html {
  scroll-padding-top: 80px;
}

@media (prefers-reduced-motion: no-preference) {
  html {
    scroll-behavior: smooth;
  }
}

/* Общие стили лендинга из design/landing/style.css. Всё завёрнуто в .landing-page,
   чтобы классы .btn, .wrap, .card не задевали остальные страницы приложения */
.landing-page {
  box-sizing: border-box;
  font-family: var(--f);
  background: var(--paper);
  color: var(--night);
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
  overflow-x: hidden;
}

.landing-page *,
.landing-page *::before,
.landing-page *::after {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

.landing-page img {
  max-width: 100%;
  display: block;
}

.landing-page a {
  color: inherit;
}

.landing-page .wrap {
  max-width: 1180px;
  margin: 0 auto;
  padding: 0 24px;
}

.landing-page h1,
.landing-page h2,
.landing-page h3 {
  line-height: 1.08;
  letter-spacing: -0.03em;
  font-weight: 800;
}

.landing-page .sr {
  position: absolute;
  left: -9999px;
}

.landing-page .accent {
  color: var(--coral);
}

.landing-page .eyebrow {
  font: 700 13px/1 var(--f);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--lime);
  margin-bottom: 18px;
}

.landing-page .eyebrow.dark {
  color: var(--night);
}

.landing-page .ic {
  width: 24px;
  height: 24px;
}

.landing-page .lg-i {
  width: 160px;
  height: 42px;
  border-radius: 12px;
}

.landing-page .lead2 {
  color: var(--stone);
  font-size: 18px;
  max-width: 26em;
}

.landing-page .tile {
  width: 56px;
  height: 56px;
  border-radius: 16px;
  background: var(--topo);
  display: grid;
  place-items: center;
  color: var(--night);
}

.landing-page .tile .ic {
  width: 28px;
  height: 28px;
}

.landing-page .tile.light {
  background: var(--paper);
  width: 64px;
  height: 64px;
}

.landing-page .btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--coral);
  color: var(--night);
  font: 700 16px var(--f);
  padding: 15px 28px;
  border-radius: 999px;
  text-decoration: none;
  border: 2px solid var(--coral);
  cursor: pointer;
  transition: transform 0.2s, filter 0.2s, box-shadow 0.2s;
}

.landing-page .btn:hover {
  transform: translateY(-2px);
  filter: brightness(1.07);
  box-shadow: 0 10px 28px -10px rgba(255, 104, 88, 0.8);
}

.landing-page .btn:disabled {
  opacity: 0.7;
  cursor: default;
  transform: none;
  filter: none;
  box-shadow: none;
}

.landing-page .btn:focus-visible,
.landing-page input:focus-visible,
.landing-page a:focus-visible {
  outline: 3px solid var(--lime);
  outline-offset: 3px;
}

.landing-page .btn-sm {
  padding: 10px 22px;
  font-size: 14px;
}

.landing-page .btn-ghost {
  background: transparent;
  color: #fff;
  border-color: rgba(244, 242, 235, 0.7);
}

.landing-page .btn-ghost:hover {
  background: rgba(244, 242, 235, 0.12);
  box-shadow: none;
  filter: none;
}

.landing-page .u {
  position: relative;
  white-space: nowrap;
}

.landing-page .u::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -10px;
  height: 10px;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 10' preserveAspectRatio='none'%3E%3Cpath d='M2 7 C40 2 70 9 110 5 S170 3 198 6' fill='none' stroke='%23DDF45A' stroke-width='4' stroke-linecap='round'/%3E%3C/svg%3E")
    center/100% 100% no-repeat;
}

.landing-page .problem .u::after {
  bottom: -6px;
}

.landing-page .rv {
  opacity: 0;
  transform: translateY(22px);
  transition: opacity 0.7s, transform 0.7s;
}

.landing-page .rv.in {
  opacity: 1;
  transform: none;
}

@media (max-width: 640px) {
  .landing-page .btn {
    width: 100%;
  }

  .landing-page .nav .btn {
    width: auto;
  }
}

@media (prefers-reduced-motion: reduce) {
  .landing-page *,
  .landing-page *::before,
  .landing-page *::after {
    animation: none !important;
    transition-duration: 0.01ms !important;
  }

  .landing-page .rv {
    opacity: 1;
    transform: none;
  }
}
</style>

