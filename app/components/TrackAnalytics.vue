<script setup>
import {
  DIFFICULTY_SLOPE,
  EFFORT_ASCENT_DIVISOR_M,
  normalizeDifficultyTrackFields
} from '#shared/utils/trackDifficulty'
import {
  analyticsAscentMismatch,
  buildAnalytics,
  pointAtDistanceKm
} from '#shared/utils/trackAnalytics'
import {
  formatMetricNumber,
  formatMetricPercent,
  formatMetricValue
} from '~/utils/trackMetricCards'

// Блок «Аналитика» на странице трека: четыре графика по точкам, пришедшим на
// карту. Числа в шапке — с сервера (карточка показателей), графики дают форму;
// когда точки прорежены для карты, подпись честно об этом говорит.
// Библиотек для графиков не нужно: SVG рисует AnalyticsChart.vue.

const props = defineProps({
  // Трек из API: из него берём итоговые метрики для шапки блока
  track: { type: Object, default: null },
  // Сегменты трека [lon, lat, ele] — те же точки, что пришли на карту
  segments: { type: Array, default: () => [] }
})

// hover — на графике выбрана дистанция (её показывает маркер на карте), leave — курсор ушёл
const emit = defineEmits(['hover', 'leave'])

// Узкий экран: карточки сворачиваются, чтобы четыре графика не растягивали страницу
const COMPACT_QUERY = '(max-width: 860px)'

// Иконки карточек — тот же штриховой стиль, что у заголовков блоков трека
const ICONS = {
  histogram: ['M4 20h16', 'M6 20V9', 'M10 20V5', 'M14 20v-7', 'M18 20V11'],
  climb: ['M4 14l4-5 3 3 4-6 5 5', 'M4 20h16'],
  effort: ['M4 20V11', 'M9 20V5', 'M14 20v-9', 'M19 20V8', 'M3 20h18'],
  bands: ['M4 6h16', 'M4 12h10', 'M4 18h6', 'M21 6v12']
}

const uid = useId()

const analytics = computed(() => buildAnalytics(props.segments))

const serverInfo = computed(() => {
  const current = props.track ?? {}

  return {
    ...normalizeDifficultyTrackFields(current),
    difficultyBreakdown: current.difficultyBreakdown ?? null
  }
})

// Итоговые числа для шапки: с сервера, а если трек ещё не оценён — из аналитики
const headline = computed(() => {
  const server = serverInfo.value
  const stats = analytics.value.stats

  return {
    maxSlopePct: server.maxSlopePct ?? stats?.maxSlopePct ?? null,
    steepSharePct: server.steepSharePct ?? stats?.steepSharePct ?? null,
    effortKm: server.difficultyBreakdown?.effortKm ?? stats?.effortKm ?? null,
    minElevationM: server.minElevationM ?? stats?.minElevationM ?? null,
    maxElevationM: server.maxElevationM ?? stats?.maxElevationM ?? null
  }
})

const chips = computed(() => {
  const data = headline.value
  const list = []

  const maxSlope = formatMetricPercent(data.maxSlopePct)
  if (maxSlope) {
    list.push({ key: 'maxSlope', label: 'Максимальный уклон', value: maxSlope })
  }

  const steepShare = formatMetricPercent(data.steepSharePct)
  if (steepShare) {
    list.push({
      key: 'steepShare',
      label: `Круче ${DIFFICULTY_SLOPE.steepPct} %`,
      value: steepShare
    })
  }

  const effort = formatMetricValue(data.effortKm, 'км')
  if (effort) list.push({ key: 'effort', label: 'Км-усилия', value: effort })

  if (Number.isFinite(data.minElevationM) && Number.isFinite(data.maxElevationM)) {
    const min = formatMetricNumber(data.minElevationM, { whole: true })
    const max = formatMetricValue(data.maxElevationM, 'м', { whole: true })
    if (min && max) list.push({ key: 'elevation', label: 'Высота', value: `${min}–${max}` })
  }

  return list
})

// Графики строятся по точкам, прореженным для карты: если набор разошёлся с
// карточкой трека, честно об этом пишем
const mismatchNote = computed(() => analyticsAscentMismatch(analytics.value.stats, props.track))

// Координаты точки по дистанции с графика — для маркера на 2D-карте трека
let hovering = false

function onChartHover(payload) {
  const km = Number(payload?.distanceKm)
  if (!Number.isFinite(km)) return

  const point = pointAtDistanceKm(analytics.value.points, km)
  if (!point) return

  hovering = true
  emit('hover', { lat: point.lat, lon: point.lon, distanceKm: km })
}

function onChartLeave() {
  if (!hovering) return

  hovering = false
  emit('leave')
}

// Описание четырёх карточек: заголовок, короткий итог, форма графика и данные.
// Тексты собираются здесь, чтобы шаблон остался простым
const cards = computed(() => {
  const charts = analytics.value.charts
  const stats = analytics.value.stats
  if (!charts || !stats) return []

  const kmSuffix = (binSizeKm) =>
    binSizeKm === 1 ? 'по километрам' : `по отрезкам ${binSizeKm} км`

  // Итоги в подписях — те же числа, что в чипах и карточках показателей:
  // с сервера, а если трек ещё не оценён — из аналитики
  const headlineData = headline.value
  const serverAscent = Number(props.track?.ascentM)
  const serverDescent = Number(props.track?.descentM)
  const ascentText =
    formatMetricValue(Number.isFinite(serverAscent) ? Math.round(serverAscent) : stats.ascentM, 'м', {
      whole: true
    }) ?? '—'
  const descentText =
    formatMetricValue(
      Number.isFinite(serverDescent) ? Math.round(serverDescent) : stats.descentM,
      'м',
      { whole: true }
    ) ?? '—'
  const effortValue = headlineData.effortKm ?? stats.effortKm

  const histogramBins = charts.slopeHistogram.bins
  const histogramReady = charts.slopeHistogram.evaluatedKm > 0
  const bands = charts.altitudeBands.bands
  const peakBand = bands.find((band) => band.isPeak) ?? null

  const rowWidth = (sharePct) => (sharePct > 0 ? `${Math.max(sharePct, 2)}%` : '0%')

  return [
    {
      key: 'histogram',
      title: 'Доли уклонов',
      icon: 'histogram',
      subtitle: 'сколько пройденного пути приходится на каждую ступень уклона',
      summary: histogramReady
        ? `оценено ${formatMetricValue(charts.slopeHistogram.evaluatedKm, 'км') ?? '—'} пути`
        : 'нет оценённых участков',
      kind: null,
      rows: histogramReady
        ? histogramBins.map((bin) => ({
            key: bin.key,
            label: bin.label,
            tone: bin.tone,
            width: rowWidth(bin.sharePct),
            value: formatMetricPercent(bin.sharePct) ?? '0%',
            title: `${bin.label} — ${formatMetricPercent(bin.sharePct) ?? '0%'} пути`
          }))
        : [],
      emptyText: histogramReady ? null : 'Недостаточно точек для расчёта уклонов',
      ariaLabel: 'Доли уклонов: распределение пройденного пути по ступеням уклона'
    },
    {
      key: 'effort',
      title: 'Километры-усилия',
      icon: 'effort',
      subtitle:
        `длина + набор / ${EFFORT_ASCENT_DIVISOR_M}, ` +
        `${kmSuffix(charts.effortByKm.binSizeKm)}`,
      summary: `всего ${formatMetricNumber(effortValue) ?? '—'} км-усилий`,
      kind: 'bars',
      chart: charts.effortByKm,
      height: 164,
      emptyText: null,
      note:
        `Пунктир — среднее на ${charts.effortByKm.binSizeKm === 1 ? 'километр' : 'отрезок'}: ` +
        `${formatMetricValue(charts.effortByKm.mean, 'км') ?? '—'} км-усилий`,
      ariaLabel:
        `Километры-усилия по километрам: всего ` +
        `${formatMetricNumber(effortValue) ?? '—'} км-усилий`
    },
    {
      key: 'climb',
      title: 'Набор и спуск',
      icon: 'climb',
      subtitle: `набор вверх и спуск вниз, ${kmSuffix(charts.climbByKm.binSizeKm)}`,
      summary: `набор ${ascentText} · спуск ${descentText}`,
      kind: 'diverging',
      chart: charts.climbByKm,
      height: 164,
      emptyText: null,
      ariaLabel: `Набор и спуск по километрам: набор ${ascentText}, спуск ${descentText}`
    },
    {
      key: 'bands',
      title: 'Высотные пояса',
      icon: 'bands',
      subtitle:
        charts.altitudeBands.stepM > 0
          ? `сколько пути на каждой высоте, шаг ${charts.altitudeBands.stepM} м`
          : 'сколько пути на каждой высоте',
      summary: peakBand
        ? `дольше всего — ${peakBand.label}: ${formatMetricPercent(peakBand.sharePct) ?? '—'}`
        : 'нет данных',
      kind: null,
      rows: bands.map((band) => ({
        key: band.key,
        label: band.label,
        tone: band.isPeak ? 'peak' : 'band',
        width: rowWidth(band.sharePct),
        value: formatMetricPercent(band.sharePct) ?? '0%',
        title:
          `${band.label} — ${formatMetricPercent(band.sharePct) ?? '0%'} пути ` +
          `(${formatMetricValue(band.distanceKm, 'км') ?? '—'})`
      })),
      emptyText: bands.length ? null : 'Нет данных о высоте',
      ariaLabel: 'Высотные пояса: распределение пути по высотам'
    }
  ]
})

// Узкий экран: карточки сворачиваются, по умолчанию открыта первая. На десктопе
// все графики видны сразу, кнопка-шеврон не показывается
const isCompact = ref(false)
const openCards = reactive({})
let media = null

function isOpen(key) {
  if (!isCompact.value) return true
  if (key in openCards) return openCards[key]

  return key === cards.value[0]?.key
}

function toggleCard(key) {
  openCards[key] = !isOpen(key)
}

function syncCompact() {
  isCompact.value = Boolean(media?.matches)
}

// Сменили трек — курсор с графика ушёл вместе с прежними данными
watch(
  () => props.segments,
  () => {
    onChartLeave()
  }
)

onMounted(() => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return

  media = window.matchMedia(COMPACT_QUERY)
  syncCompact()
  media.addEventListener?.('change', syncCompact)
})

onBeforeUnmount(() => {
  media?.removeEventListener?.('change', syncCompact)
  media = null

  // Блок исчез — маркер на карте тоже должен уйти
  if (hovering) {
    hovering = false
    emit('leave')
  }
})
</script>

<template>
  <section class="ta" aria-label="Аналитика трека">
    <p v-if="!analytics.available" class="ta__empty">
      {{
        analytics.reason === 'no_elevation'
          ? 'В треке нет данных о высоте — аналитика недоступна'
          : 'В треке слишком мало точек для аналитики'
      }}
    </p>

    <template v-else>
      <!-- Итоговые числа — с сервера, как в карточках показателей -->
      <ul v-if="chips.length" class="ta__chips">
        <li v-for="chip in chips" :key="chip.key" class="ta__chip">
          <span class="ta__chip-label">{{ chip.label }}</span>
          <span class="ta__chip-value">{{ chip.value }}</span>
        </li>
      </ul>

      <p v-if="mismatchNote" class="ta__note">
        Графики построены по точкам, прореженным для карты; итоговые метрики трека
        считаются на сервере по полному GPX и могут немного отличаться.
      </p>

      <div class="ta__grid">
        <article
          v-for="card in cards"
          :key="card.key"
          class="ta-card"
          :class="`ta-card--${card.key}`"
        >
          <header class="ta-card__head">
            <div class="ta-card__heading">
              <h3 class="ta-card__title">
                <svg class="ta-card__icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path v-for="(d, index) in ICONS[card.icon]" :key="index" :d="d" />
                </svg>
                <span>{{ card.title }}</span>
              </h3>
              <p class="ta-card__subtitle">{{ card.subtitle }}</p>
              <p class="ta-card__summary" :title="card.summary">{{ card.summary }}</p>
            </div>

            <button
              v-if="isCompact"
              type="button"
              class="ta-card__toggle"
              :aria-expanded="isOpen(card.key)"
              :aria-controls="`ta-${uid}-${card.key}`"
              :aria-label="
                isOpen(card.key)
                  ? `Свернуть график «${card.title}»`
                  : `Показать график «${card.title}»`
              "
              @click="toggleCard(card.key)"
            >
              <svg
                class="ta-card__chevron"
                :class="{ 'ta-card__chevron--open': isOpen(card.key) }"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
          </header>

          <div
            v-show="!isCompact || isOpen(card.key)"
            :id="`ta-${uid}-${card.key}`"
            class="ta-card__body"
          >
            <p v-if="card.emptyText" class="ta-card__empty">{{ card.emptyText }}</p>

            <template v-else-if="card.kind">
              <AnalyticsChart
                :kind="card.kind"
                :chart="card.chart"
                :height="card.height"
                :aria-label="card.ariaLabel"
                @hover="onChartHover"
                @leave="onChartLeave"
              />
            </template>

            <ul v-else class="ta-rows">
              <li v-for="row in card.rows" :key="row.key" class="ta-row" :title="row.title">
                <span class="ta-row__label">{{ row.label }}</span>
                <span class="ta-row__track" aria-hidden="true">
                  <i
                    class="ta-row__bar"
                    :class="`ta-row__bar--${row.tone}`"
                    :style="{ width: row.width }"
                  ></i>
                </span>
                <span class="ta-row__value">{{ row.value }}</span>
              </li>
            </ul>

            <p v-if="card.note" class="ta-card__note">{{ card.note }}</p>
          </div>
        </article>
      </div>
    </template>
  </section>
</template>

<style scoped>
/* Блок «Аналитика» внутри панели трека: цвета и скругления — как у карточек
   показателей (--tm-forest, --tm-card, --tm-border, --tm-radius-sm) */
.ta {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  color: var(--tm-forest);
  -webkit-font-smoothing: antialiased;
}

.ta__empty {
  margin: 0;
  padding: 12px 14px;
  border: 1px dashed var(--tm-border);
  border-radius: var(--tm-radius-sm);
  background: color-mix(in srgb, var(--tm-forest) 4%, var(--tm-card));
  color: var(--tm-ink-muted);
  font-size: 13px;
}

.ta__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ta__chip {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 5px 10px;
  border: 1px solid var(--tm-border);
  border-radius: 999px;
  background: #fffdf7;
  font-size: 12px;
  line-height: 1.2;
}

.ta__chip-label {
  color: var(--tm-ink-muted);
}

.ta__chip-value {
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}

.ta__note {
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 12px;
  line-height: 1.4;
}

/* Сетка из шести колонок: усилие и высотные пояса — во всю ширину,
   гистограмма и набор — по половине */
.ta__grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 12px;
  align-items: start;
}

.ta-card--effort,
.ta-card--bands {
  grid-column: span 3;
}

.ta-card--histogram,
.ta-card--climb {
  grid-column: span 3;
}

.ta-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--tm-border);
  border-radius: var(--tm-radius-sm);
  background: #fffdf7;
}

.ta-card__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.ta-card__heading {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ta-card__title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.25;
}

.ta-card__icon {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ta-card__subtitle {
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 11px;
  line-height: 1.3;
}

.ta-card__summary {
  margin: 0;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.3;
}

.ta-card__toggle {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--tm-border);
  border-radius: 999px;
  background: transparent;
  color: var(--tm-forest);
  cursor: pointer;
}

.ta-card__toggle:focus-visible {
  outline: 2px solid var(--tm-forest);
  outline-offset: 2px;
}

.ta-card__chevron {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 0.15s ease;
}

.ta-card__chevron--open {
  transform: rotate(180deg);
}

.ta-card__body {
  margin-top: 10px;
  min-width: 0;
}

.ta-card__empty {
  margin: 0;
  padding: 10px 12px;
  border: 1px dashed var(--tm-border);
  border-radius: 12px;
  color: var(--tm-ink-muted);
  font-size: 12px;
  line-height: 1.35;
}

.ta-card__note {
  margin: 6px 0 0;
  color: var(--tm-ink-muted);
  font-size: 11px;
  line-height: 1.35;
}

/* Строки с долями: подпись — полоса — число. Полоса растягивается на ширину
   трека, поэтому доли читаются и без осей */
.ta-rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ta-row {
  display: grid;
  grid-template-columns: minmax(0, 10.5em) minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.ta-row__label {
  min-width: 0;
  color: var(--tm-ink-muted);
  line-height: 1.2;
}

.ta-row__track {
  position: relative;
  height: 10px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--tm-forest) 7%, transparent);
}

.ta-row__bar {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--tm-forest);
}

.ta-row__bar--up-gentle {
  background: color-mix(in srgb, var(--tm-lime) 60%, #fffdf7);
}

.ta-row__bar--up {
  background: var(--tm-lime);
}

.ta-row__bar--up-steep {
  background: var(--tm-coral);
}

.ta-row__bar--up-very-steep {
  background: var(--tm-warning);
}

.ta-row__bar--down-gentle {
  background: color-mix(in srgb, var(--tm-forest) 18%, transparent);
}

.ta-row__bar--down-mild {
  background: color-mix(in srgb, var(--tm-forest) 32%, transparent);
}

.ta-row__bar--down {
  background: color-mix(in srgb, var(--tm-forest) 50%, transparent);
}

.ta-row__bar--down-steep {
  background: var(--tm-coral);
}

.ta-row__bar--band {
  background: color-mix(in srgb, var(--tm-forest) 36%, transparent);
}

.ta-row__bar--peak {
  background: var(--tm-coral);
}

.ta-row__value {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

@media (max-width: 860px) {
  .ta__grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .ta-card--effort,
  .ta-card--bands,
  .ta-card--histogram,
  .ta-card--climb {
    grid-column: auto;
  }
}

@media (max-width: 600px) {
  .ta-row {
    grid-template-columns: minmax(0, 7.5em) minmax(0, 1fr) auto;
    gap: 6px;
    font-size: 11px;
  }
}
</style>
