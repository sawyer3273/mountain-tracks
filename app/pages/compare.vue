<script setup>
import { buildAnalytics } from '#shared/utils/trackAnalytics'
import {
  buildComparePath,
  buildSummaryRows,
  compareElevationBands,
  compareSlopeBins,
  compareSpeedBins
} from '#shared/utils/trackCompare'
import { formatTrackDate } from '#shared/utils/trackDate'
import { copyToClipboard } from '~/utils/clipboard'
import { buildElevationProfile } from '~/utils/elevationProfile'

// Страница сравнения двух треков: /compare?a=<slug>&b=<slug>. Общий вид —
// дашборд: компактная шапка, одна карта на два трека и две колонки A/B.
// Итоговые числа и скорость по километрам считает сервер (/api/compare),
// профили и распределения — те же чистые функции, что на странице трека:
// app/utils/elevationProfile.js и shared/utils/trackAnalytics.js. Оси профиля
// и шкалы распределений общие для обоих треков, поэтому колонки сравниваются
// напрямую.

// Цвета сторон: A — синий, B — коралл из палитры бренда. Они же уходят в
// карту, профили, полосы распределений и заголовки колонок
const SIDE_COLORS = { a: '#1c64d8', b: '#ff6858' }

const route = useRoute()
const requestFetch = useRequestFetch()
const requestEvent = useRequestEvent()

const refA = computed(() => String(route.query.a ?? '').trim())
const refB = computed(() => String(route.query.b ?? '').trim())

async function fetchCompare(a, b) {
  if (!a) return { empty: true }

  const query = new URLSearchParams({ a })
  if (b) query.set('b', b)

  try {
    return await requestFetch(`/api/compare?${query.toString()}`)
  } catch (error) {
    return {
      __failed: true,
      statusCode: error?.statusCode || error?.status || 500,
      message: error?.data?.message || 'Не удалось сравнить треки'
    }
  }
}

const { data: pageData } = await useAsyncData(
  `compare:${refA.value}:${refB.value}`,
  () => fetchCompare(refA.value, refB.value),
  { watch: [refA, refB] }
)

const failure = computed(() => {
  if (!pageData.value?.__failed) return null

  return {
    statusCode: Number(pageData.value.statusCode) || 500,
    message: pageData.value.message || 'Не удалось сравнить треки'
  }
})

// 404 от API — это и для поисковика 404: трек удалён или закрыт
if (import.meta.server && requestEvent && failure.value?.statusCode === 404) {
  setResponseStatus(requestEvent, 404)
}

// Второй трек не нашёлся, а первый мог остаться: предлагаем выбрать другой B
const secondFailed = computed(
  () =>
    failure.value?.statusCode === 404 &&
    /Второй/i.test(failure.value.message) &&
    Boolean(refA.value)
)

const sideA = computed(() => pageData.value?.a ?? null)
const sideB = computed(() => pageData.value?.b ?? null)
const trackA = computed(() => sideA.value?.track ?? null)
const trackB = computed(() => sideB.value?.track ?? null)

const segmentsA = computed(() =>
  Array.isArray(sideA.value?.segments) ? sideA.value.segments : []
)
const segmentsB = computed(() =>
  Array.isArray(sideB.value?.segments) ? sideB.value.segments : []
)

const analyticsA = computed(() => buildAnalytics(segmentsA.value))
const analyticsB = computed(() => buildAnalytics(segmentsB.value))
const profileA = computed(() => buildElevationProfile(segmentsA.value))
const profileB = computed(() => buildElevationProfile(segmentsB.value))

const summaryRows = computed(() =>
  trackA.value && trackB.value
    ? buildSummaryRows(
        trackA.value,
        trackB.value,
        sideA.value?.pace ?? null,
        sideB.value?.pace ?? null
      )
    : []
)

const timeEstimatedNote = computed(() => {
  const a = trackA.value?.timeEstimated === true
  const b = trackB.value?.timeEstimated === true
  if (!trackA.value || !trackB.value) return ''
  if (a && b) return 'В обоих треках нет отметок времени — время в движении оценено по расстоянию и набору'
  if (a) return 'В треке A нет отметок времени — время в движении оценено по расстоянию и набору'
  if (b) return 'В треке B нет отметок времени — время в движении оценено по расстоянию и набору'

  return ''
})

// Общие оси профилей: диапазон высот по обоим трекам с запасом и общая длина
const profileDomain = computed(() => {
  const elevations = [...profileA.value.points, ...profileB.value.points]
    .map((point) => point.elevationM)
    .filter((value) => Number.isFinite(value))
  const maxKm = Math.max(profileA.value.totalKm, profileB.value.totalKm, 0.001)

  if (!elevations.length) return { min: 0, max: 1, maxKm }

  const min = Math.min(...elevations)
  const max = Math.max(...elevations)
  const pad = Math.max(10, (max - min) * 0.1)

  return { min: min - pad, max: max + pad, maxKm }
})

function maxShareOf(bins, keys) {
  let max = 0

  for (const bin of bins) {
    for (const key of keys) {
      if (bin[key] === null || bin[key] === undefined) continue

      const value = Number(bin[key])
      if (Number.isFinite(value) && value > max) max = value
    }
  }

  return max
}

// Столбик каждой колонки масштабируется по общей максимальной доле двух
// треков: ширина полосы в A и B сравнима напрямую, а не «сама с собой»
function sideBars(bins, key, maxShare) {
  return bins.map((bin) => {
    const raw = bin[key]
    const sharePct =
      raw === null || raw === undefined || !Number.isFinite(Number(raw)) ? null : Number(raw)

    return {
      key: bin.key,
      label: bin.label,
      sharePct,
      barWidthPct:
        sharePct !== null && maxShare > 0 ? Math.min(100, (sharePct / maxShare) * 100) : 0
    }
  })
}

const slopeComparison = computed(() => compareSlopeBins(analyticsA.value, analyticsB.value))

const slopeView = computed(() => {
  const data = slopeComparison.value
  const maxShare = maxShareOf(data.bins, ['shareA', 'shareB'])

  return {
    a: data.availableA ? sideBars(data.bins, 'shareA', maxShare) : [],
    b: data.availableB ? sideBars(data.bins, 'shareB', maxShare) : []
  }
})

const elevationComparison = computed(() =>
  compareElevationBands(analyticsA.value.points, analyticsB.value.points)
)

const elevationView = computed(() => {
  const data = elevationComparison.value
  const maxShare = maxShareOf(data.bins, ['shareA', 'shareB'])

  return {
    a: data.availableA ? sideBars(data.bins, 'shareA', maxShare) : [],
    b: data.availableB ? sideBars(data.bins, 'shareB', maxShare) : []
  }
})

const speedComparison = computed(() =>
  compareSpeedBins(sideA.value?.pace ?? null, sideB.value?.pace ?? null)
)

const speedView = computed(() => {
  const data = speedComparison.value
  const maxShare = maxShareOf(data.bins, ['shareA', 'shareB'])

  return {
    a: data.availableA ? sideBars(data.bins, 'shareA', maxShare) : [],
    b: data.availableB ? sideBars(data.bins, 'shareB', maxShare) : []
  }
})

// Карта получает обе линии и цвета сторон одним списком
const mapTracks = computed(() => {
  const list = [
    {
      side: 'a',
      name: trackA.value?.name || 'Трек A',
      color: SIDE_COLORS.a,
      segments: segmentsA.value
    }
  ]

  if (trackB.value) {
    list.push({
      side: 'b',
      name: trackB.value.name,
      color: SIDE_COLORS.b,
      segments: segmentsB.value
    })
  }

  return list
})

const compareMapEl = ref(null)

// Наведение на профиль в колонке показывает точку на общей карте
function onProfileHover(point) {
  compareMapEl.value?.showPoint(point?.side, point)
}

function clearMapPoint() {
  compareMapEl.value?.clearPoint()
}

const { data: session } = await useFetch('/api/auth/me', { key: 'auth-session' })
const isAuthenticated = computed(() => Boolean(session.value?.user))

function onPickA(value) {
  if (value) navigateTo(buildComparePath(value))
}

function onPickB(value) {
  if (!value || !trackA.value) return

  navigateTo(buildComparePath(trackA.value.slug || trackA.value.id, value))
}

const origin = useRequestURL().origin

const canonicalUrl = computed(() => {
  if (trackA.value && trackB.value) {
    return `${origin}${buildComparePath(
      trackA.value.slug || trackA.value.id,
      trackB.value.slug || trackB.value.id
    )}`
  }
  if (trackA.value) {
    return `${origin}${buildComparePath(trackA.value.slug || trackA.value.id)}`
  }

  return `${origin}/compare`
})

const shareStatus = ref('')
let shareTimer = null

async function shareComparison() {
  const copied = await copyToClipboard(canonicalUrl.value)
  shareStatus.value = copied
    ? 'Ссылка на сравнение скопирована'
    : 'Не удалось скопировать ссылку — скопируйте адрес из строки браузера'

  if (shareTimer) clearTimeout(shareTimer)
  shareTimer = setTimeout(() => {
    shareStatus.value = ''
  }, 4000)
}

onBeforeUnmount(() => {
  if (shareTimer) clearTimeout(shareTimer)
})

// Подписи для шапки и колонок: значения те же, что в карточках трека
const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const wholeFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const thinSpace = (text) => text.replace(/\u00A0/g, '\u202F')

function formatKm(value) {
  return `${thinSpace(numberFormat.format(Number(value) || 0))} км`
}

function formatAscent(value) {
  return `${thinSpace(wholeFormat.format(Number(value) || 0))} м`
}

function trackLink(track) {
  if (!track) return '/compare'

  return track.slug
    ? `/track/${encodeURIComponent(track.slug)}`
    : { path: '/map', query: { track: track.id } }
}

function ownerLink(track) {
  const owner = track?.owner
  if (!owner?.username || owner.profileHidden) return ''

  return `/u/${encodeURIComponent(owner.username)}`
}

function ownerName(track) {
  return track?.owner?.name || 'Пользователь'
}

function trackDateText(track) {
  return formatTrackDate(track).replace(/ \(дата загрузки\)$/, '')
}

const seoTitle = computed(() => {
  if (trackA.value && trackB.value) {
    return `${trackA.value.name} и ${trackB.value.name} — сравнение треков — Трекаем`
  }
  if (trackA.value) return `${trackA.value.name} — сравнение треков — Трекаем`

  return 'Сравнение треков — Трекаем'
})

const seoDescription = computed(() => {
  const brief = (track) =>
    `${track.name}: ${formatKm(track.distanceKm)}, набор ${formatAscent(track.ascentM)}`

  if (trackA.value && trackB.value) {
    return `${brief(trackA.value)}; ${brief(trackB.value)}. Профили высоты, уклоны, скорости и лучшие километры рядом.`
  }
  if (trackA.value) {
    return `${brief(trackA.value)}. Выберите второй трек и сравните маршруты.`
  }

  return 'Сравните два трека горных походов: длина, набор высоты, время в движении, профили высоты, уклоны и скорость по километрам.'
})

// Обложка первого трека — как картинка для соцсетей; без неё общий og-image
const ogImage = computed(() => {
  const cover = trackA.value?.coverUrl
  if (cover) return /^https?:\/\//i.test(cover) ? cover : `${origin}${cover}`

  return `${origin}/og-image.png`
})

const ogImageAlt = computed(() => {
  if (trackA.value?.coverCaption) return trackA.value.coverCaption
  if (trackA.value && trackB.value) {
    return `Сравнение треков ${trackA.value.name} и ${trackB.value.name}`
  }

  return trackA.value?.name || 'Трекаем'
})

// Индексируем только состоявшееся сравнение двух публичных треков
const isIndexable = computed(() => pageData.value?.isPublic === true)

useSeoMeta({
  title: () => seoTitle.value,
  description: () => seoDescription.value,
  ogTitle: () => seoTitle.value,
  ogDescription: () => seoDescription.value,
  ogType: 'website',
  ogUrl: () => canonicalUrl.value,
  ogImage: () => ogImage.value,
  ogImageAlt: () => ogImageAlt.value,
  twitterCard: 'summary_large_image',
  twitterTitle: () => seoTitle.value,
  twitterDescription: () => seoDescription.value,
  twitterImage: () => ogImage.value,
  robots: () => (isIndexable.value ? 'index, follow' : 'noindex, nofollow')
})

useHead(() => ({
  link: trackA.value && trackB.value ? [{ rel: 'canonical', href: canonicalUrl.value }] : []
}))
</script>

<template>
  <main class="compare-page">
    <AuthBar />

    <section v-if="failure" class="compare-state">
      <div class="compare-state__icon" aria-hidden="true">⚖️</div>
      <h1 class="compare-state__title">Сравнение не открылось</h1>
      <p class="compare-state__text">{{ failure.message }}</p>
      <div class="compare-state__actions">
        <NuxtLink
          v-if="secondFailed"
          class="compare-button compare-button--primary"
          :to="buildComparePath(refA)"
        >
          Выбрать другой второй трек
        </NuxtLink>
        <NuxtLink class="compare-button" to="/compare">Выбрать другие треки</NuxtLink>
      </div>
    </section>

    <section v-else-if="!refA" class="compare-panel compare-intro">
      <p class="compare-eyebrow">Трекаем</p>
      <h1 class="compare-intro__title">Сравнение треков</h1>
      <p class="compare-intro__text">
        Сначала выберите первый трек — второй добавите на следующем шаге. Сравним длину,
        набор высоты, время в движении, профили высоты, уклоны и скорость по километрам.
      </p>
      <ComparePicker mode="a" :is-authenticated="isAuthenticated" @select="onPickA" />
    </section>

    <template v-else-if="trackA">
      <header class="compare-header">
        <div class="compare-header__main">
          <p class="compare-eyebrow">Сравнение треков</p>
          <h1 class="compare-header__title">
            {{ trackB ? `${trackA.name} и ${trackB.name}` : trackA.name }}
          </h1>
          <p v-if="!trackB" class="compare-header__subtitle">
            Выберите второй трек для сравнения
          </p>
        </div>
        <div class="compare-header__actions">
          <button
            v-if="trackB"
            type="button"
            class="compare-button compare-button--primary"
            @click="shareComparison"
          >
            Поделиться
          </button>
          <NuxtLink
            v-if="trackB"
            class="compare-button"
            :to="buildComparePath(trackA.slug || trackA.id)"
          >
            Сменить трек B
          </NuxtLink>
          <NuxtLink class="compare-button compare-button--ghost" to="/compare">
            Другие треки
          </NuxtLink>
        </div>
        <p v-if="shareStatus" class="compare-header__status" role="status">{{ shareStatus }}</p>
      </header>

      <section v-if="!trackB" class="compare-panel compare-panel--picker">
        <div class="compare-track-chip">
          <span class="compare-track-chip__side compare-track-chip__side--a">A</span>
          <div class="compare-track-chip__body">
            <NuxtLink class="compare-track-chip__name" :to="trackLink(trackA)">
              {{ trackA.name }}
            </NuxtLink>
            <span class="compare-track-chip__meta">
              {{ ownerName(trackA) }} · {{ trackDateText(trackA) }} ·
              {{ formatKm(trackA.distanceKm) }} · набор {{ formatAscent(trackA.ascentM) }}
            </span>
          </div>
        </div>
        <h2 class="compare-panel__title">Второй трек</h2>
        <ComparePicker
          mode="b"
          :exclude-track-id="trackA.id"
          :is-authenticated="isAuthenticated"
          @select="onPickB"
        />
      </section>

      <template v-else>
        <section class="compare-panel compare-map-panel" aria-label="Карта двух треков">
          <div class="compare-legend">
            <span class="compare-legend__item">
              <i class="compare-legend__dot compare-legend__dot--a" aria-hidden="true" />
              <strong>A</strong> {{ trackA.name }}
            </span>
            <span class="compare-legend__item">
              <i class="compare-legend__dot compare-legend__dot--b" aria-hidden="true" />
              <strong>B</strong> {{ trackB.name }}
            </span>
          </div>
          <ClientOnly>
            <CompareMap ref="compareMapEl" :tracks="mapTracks" />
            <template #fallback>
              <p class="compare-panel__hint">Загружаем карту…</p>
            </template>
          </ClientOnly>
        </section>

        <section class="compare-panel" aria-labelledby="compare-summary-title">
          <h2 id="compare-summary-title" class="compare-panel__title">Итоги</h2>
          <CompareSummary :rows="summaryRows" :track-a="trackA" :track-b="trackB" />
          <p v-if="timeEstimatedNote" class="compare-panel__hint">{{ timeEstimatedNote }}</p>
        </section>


        <div class="compare-columns">
          <section class="compare-panel compare-col compare-col--a" aria-label="Трек A">
            <header class="compare-col__head">
              <span class="compare-col__badge compare-col__badge--a">A</span>
              <div class="compare-col__head-body">
                <NuxtLink class="compare-col__name" :to="trackLink(trackA)">
                  {{ trackA.name }}
                </NuxtLink>
                <p class="compare-col__meta">
                  <NuxtLink v-if="ownerLink(trackA)" :to="ownerLink(trackA)">
                    {{ ownerName(trackA) }}
                  </NuxtLink>
                  <span v-else>{{ ownerName(trackA) }}</span>
                  · {{ trackDateText(trackA) }}
                </p>
              </div>
            </header>

            <h3 class="compare-col__subtitle">Профиль высоты</h3>
            <CompareProfile
              :profile="profileA"
              :domain="profileDomain"
              side="a"
              :color="SIDE_COLORS.a"
              :aria-label="`Профиль высоты трека ${trackA.name}`"
              @hover="onProfileHover"
              @leave="clearMapPoint"
            />

            <CompareBars
              title="Доли уклонов"
              :bins="slopeView.a"
              :color="SIDE_COLORS.a"
              empty-text="В треке нет данных о высоте — уклоны не посчитать"
            />
            <CompareBars
              title="Высотные пояса"
              :bins="elevationView.a"
              :color="SIDE_COLORS.a"
              empty-text="В треке нет данных о высоте"
            />
            <CompareBars
              title="Скорость движения"
              :bins="speedView.a"
              :color="SIDE_COLORS.a"
              empty-text="Нет данных о времени движения в GPX — скорости не посчитать"
            />
            <CompareKilometers :pace="sideA?.pace ?? null" />
          </section>

          <section class="compare-panel compare-col compare-col--b" aria-label="Трек B">
            <header class="compare-col__head">
              <span class="compare-col__badge compare-col__badge--b">B</span>
              <div class="compare-col__head-body">
                <NuxtLink class="compare-col__name" :to="trackLink(trackB)">
                  {{ trackB.name }}
                </NuxtLink>
                <p class="compare-col__meta">
                  <NuxtLink v-if="ownerLink(trackB)" :to="ownerLink(trackB)">
                    {{ ownerName(trackB) }}
                  </NuxtLink>
                  <span v-else>{{ ownerName(trackB) }}</span>
                  · {{ trackDateText(trackB) }}
                </p>
              </div>
            </header>

            <h3 class="compare-col__subtitle">Профиль высоты</h3>
            <CompareProfile
              :profile="profileB"
              :domain="profileDomain"
              side="b"
              :color="SIDE_COLORS.b"
              :aria-label="`Профиль высоты трека ${trackB.name}`"
              @hover="onProfileHover"
              @leave="clearMapPoint"
            />

            <CompareBars
              title="Доли уклонов"
              :bins="slopeView.b"
              :color="SIDE_COLORS.b"
              empty-text="В треке нет данных о высоте — уклоны не посчитать"
            />
            <CompareBars
              title="Высотные пояса"
              :bins="elevationView.b"
              :color="SIDE_COLORS.b"
              empty-text="В треке нет данных о высоте"
            />
            <CompareBars
              title="Скорость движения"
              :bins="speedView.b"
              :color="SIDE_COLORS.b"
              empty-text="Нет данных о времени движения в GPX — скорости не посчитать"
            />
            <CompareKilometers :pace="sideB?.pace ?? null" />
          </section>
        </div>
      </template>
    </template>
  </main>
</template>


<style scoped>
/* Страница сравнения в палитре страницы трека: бумажный фон, кремовые
   панели #f8f7f3, лесной текст. Цвета сторон — синий A и коралл B: ими же
   красятся линии карты, профили и колонки */
.compare-page {
  --compare-a: #1c64d8;
  --compare-b: #ff6858;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 100dvh;
  padding: 12px 16px 40px;
  background: var(--paper);
  color: var(--tm-forest);
  font-family: var(--f);
  -webkit-font-smoothing: antialiased;
}

.compare-page > * {
  box-sizing: border-box;
  width: 100%;
  max-width: 1080px;
  margin-right: auto;
  margin-left: auto;
}

.compare-page :deep(.auth-bar) {
  width: 100%;
}

.compare-eyebrow {
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.compare-panel,
.compare-header,
.compare-state {
  padding: 18px;
  border: 1px solid var(--tm-border);
  border-radius: var(--tm-radius);
  background: var(--tm-card);
  box-shadow: var(--tm-shadow);
  color: var(--tm-forest);
}

.compare-panel__title {
  margin: 0 0 12px;
  font-size: 18px;
  font-weight: 700;
}

.compare-panel__hint {
  margin: 10px 0 0;
  color: var(--tm-ink-muted);
  font-size: 13px;
  line-height: 1.45;
}

.compare-button {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 9px 16px;
  border: 1px solid color-mix(in srgb, var(--tm-forest) 18%, transparent);
  border-radius: 999px;
  background: var(--tm-card);
  color: var(--tm-forest);
  font: 700 13px/1.2 var(--f);
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.compare-button:hover {
  background: color-mix(in srgb, var(--tm-forest) 6%, var(--tm-card));
}

.compare-button:focus-visible,
.compare-col__name:focus-visible,
.compare-col__meta a:focus-visible,
.compare-track-chip__name:focus-visible,
.compare-legend__item:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.compare-button--primary {
  border-color: var(--coral);
  background: transparent;
}

.compare-button--primary:hover {
  background: color-mix(in srgb, var(--coral) 10%, transparent);
}

.compare-button--ghost {
  border-color: transparent;
  background: transparent;
}

.compare-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 44px 20px;
  text-align: center;
}

.compare-state__icon {
  font-size: 42px;
  line-height: 1;
}

.compare-state__title {
  margin: 8px 0 0;
  font-size: 24px;
  font-weight: 700;
}

.compare-state__text {
  max-width: 460px;
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 14px;
  line-height: 1.5;
}

.compare-state__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 10px;
}

.compare-intro {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 24px 22px;
}

.compare-intro__title {
  margin: 0;
  font-size: 30px;
  font-weight: 700;
  line-height: 1.15;
}

.compare-intro__text {
  max-width: 620px;
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 14px;
  line-height: 1.55;
}

.compare-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px 20px;
}

.compare-header__main {
  flex: 1 1 280px;
  min-width: 0;
}

.compare-header__title {
  margin: 4px 0 0;
  font-size: 24px;
  font-weight: 700;
  line-height: 1.2;
  overflow-wrap: anywhere;
}

.compare-header__subtitle {
  margin: 6px 0 0;
  color: var(--tm-ink-muted);
  font-size: 14px;
}

.compare-header__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.compare-header__status {
  flex: 1 1 100%;
  margin: 0;
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 700;
}

.compare-panel--picker {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.compare-panel--picker .compare-panel__title {
  margin: 0;
}

.compare-track-chip {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--tm-border);
  border-radius: 14px;
  background: color-mix(in srgb, var(--tm-forest) 3%, var(--tm-card));
}

.compare-track-chip__side {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 999px;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
}

.compare-track-chip__side--a {
  background: var(--compare-a);
}

.compare-track-chip__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.compare-track-chip__name {
  color: var(--tm-forest);
  font-size: 15px;
  font-weight: 700;
  line-height: 1.25;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.compare-track-chip__name:hover {
  text-decoration: underline;
}

.compare-track-chip__meta {
  color: var(--tm-ink-muted);
  font-size: 12px;
  line-height: 1.4;
}

.compare-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-bottom: 10px;
  font-size: 13px;
}

.compare-legend__item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.compare-legend__dot {
  display: inline-block;
  flex: 0 0 auto;
  width: 18px;
  height: 5px;
  border-radius: 999px;
}

.compare-legend__dot--a {
  background: var(--compare-a);
}

.compare-legend__dot--b {
  background: var(--compare-b);
}

/* Две колонки A/B на широком экране; на узком колонки складываются, но
   подписи сторон и цвета остаются — блоки по-прежнему читаются как A и B */
.compare-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: start;
  gap: 14px;
}

.compare-col {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  border-top: 4px solid transparent;
}

.compare-col--a {
  border-top-color: var(--compare-a);
}

.compare-col--b {
  border-top-color: var(--compare-b);
}

.compare-col__head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.compare-col__badge {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 999px;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
}

.compare-col__badge--a {
  background: var(--compare-a);
}

.compare-col__badge--b {
  background: var(--compare-b);
}

.compare-col__head-body {
  min-width: 0;
}

.compare-col__name {
  color: var(--tm-forest);
  font-size: 16px;
  font-weight: 700;
  line-height: 1.25;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.compare-col__name:hover {
  text-decoration: underline;
}

.compare-col__meta {
  margin: 3px 0 0;
  color: var(--tm-ink-muted);
  font-size: 12px;
  line-height: 1.4;
}

.compare-col__meta a {
  color: var(--accent-ink);
  font-weight: 700;
  text-decoration: none;
}

.compare-col__meta a:hover {
  text-decoration: underline;
}

.compare-col__subtitle {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
}

@media (max-width: 900px) {
  .compare-columns {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 700px) {
  .compare-page {
    padding: 10px 12px 32px;
  }

  .compare-panel,
  .compare-header,
  .compare-state {
    padding: 14px;
  }

  .compare-header__title {
    font-size: 20px;
  }

  .compare-intro__title {
    font-size: 24px;
  }
}
</style>


