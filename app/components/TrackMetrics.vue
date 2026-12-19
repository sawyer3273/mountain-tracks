<script setup>
import {
  DIFFICULTY_LEVELS,
  DIFFICULTY_SLOPE,
  difficultyGradationText,
  difficultyLevelInfo,
  normalizeDifficultyTrackFields
} from '#shared/utils/trackDifficulty'
import { buildElevationProfile } from '~/utils/elevationProfile'
import {
  buildDifficultyScale,
  difficultyMarkerPercent,
  formatDurationMinutes,
  formatMetricNumber,
  formatMetricPercent,
  formatMetricValue,
  formatScoreWord
} from '~/utils/trackMetricCards'

// Блок показателей трека: сложность, профиль высот, рельеф, уклоны и нагрузка.
// Все числа берутся из уже посчитанных метрик трека и профиля высоты — своих
// формул здесь нет, меняется только представление.

const props = defineProps({
  track: { type: Object, default: null },
  // Сегменты трека [lon, lat, ele] — те же точки, что пришли на карту
  segments: { type: Array, default: () => [] }
})

function isFiniteNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
}

const tipId = useId()
const gradientId = useId()
const areaFill = `url(#${gradientId})`

const ICONS = {
  difficulty: [
    'M3 19h18',
    'M4 19l6-11 4 6 2-3 4 8',
    'M10 8V3h5l-1.5 2.5L15 8h-5'
  ],
  elevation: ['M4 4v15h16', 'M6 15l4-4 3 2 5-6'],
  relief: ['M3 19l6-11 4 6 2-3 6 8H3z'],
  slopes: ['M3 19h18', 'M4 19L18 7', 'M13 7h5v5'],
  load: ['M4 9v6', 'M7 7v10', 'M17 7v10', 'M20 9v6', 'M7 12h10']
}

// Карандашные горы внизу карточек «Рельеф», «Уклоны» и «Нагрузка»:
// у каждой карточки свой сюжет — хребет с солнцем, крутой склон с тропой
// и массивные вершины с птицами. Штриховка и неровные линии дают эффект карандаша
const MOUNTAIN_SKETCHES = {
  relief: [
    {
      kind: 'fill',
      d: 'M2 56 C 12 54 20 50 30 48 C 38 46 44 42 50 34 C 54 28 58 25 62 27 C 68 30 72 34 78 36 C 86 38 94 30 102 22 C 112 13 122 7 128 8 C 134 9 138 17 144 24 C 152 33 160 38 172 41 C 184 44 196 46 208 43 C 218 40 228 32 238 27 C 244 24 248 27 254 33 C 262 41 272 46 286 49 C 298 51 308 53 318 55 L318 60 L2 60 Z'
    },
    {
      kind: 'faint',
      d: 'M0 59 C 16 54 30 52 46 48 C 60 45 72 47 88 45 C 104 43 116 45 132 48 C 148 51 164 53 182 52 C 200 51 214 47 232 44 C 250 41 264 45 280 50 C 294 54 308 57 320 58'
    },
    {
      kind: 'ridge',
      d: 'M2 56 C 12 54 20 50 30 48 C 38 46 44 42 50 34 C 54 28 58 25 62 27 C 68 30 72 34 78 36 C 86 38 94 30 102 22 C 112 13 122 7 128 8 C 134 9 138 17 144 24 C 152 33 160 38 172 41 C 184 44 196 46 208 43 C 218 40 228 32 238 27 C 244 24 248 27 254 33 C 262 41 272 46 286 49 C 298 51 308 53 318 55'
    },
    {
      kind: 'hatch',
      d: 'M52 36 L48 41 M57 39 L54 44 M66 29 L69 36 M71 32 L75 38 M77 36 L82 41 M124 12 L121 19 M119 17 L116 24 M114 22 L111 29 M132 12 L135 20 M136 15 L140 24 M141 21 L145 29 M146 27 L151 34 M152 32 L158 39 M159 37 L166 43 M168 40 L176 46 M232 31 L228 37 M226 35 L222 40 M242 28 L246 35 M247 31 L252 38 M253 35 L259 41 M260 39 L267 45 M272 47 L278 51 M282 49 L288 53'
    },
    {
      kind: 'detail',
      d: 'M8 57 C 18 56 26 57 36 56 M92 57 C 100 56 108 57 116 56 M186 57 C 196 56 206 57 216 56 M260 58 C 270 57 280 58 290 57 M277 18 a7 7 0 1 0 14 0 a7 7 0 1 0 -14 0 M294 18 L299 18 M291 11 L295 8 M284 9 L284 4 M277 11 L273 8 M274 18 L269 18 M277 25 L273 28 M284 27 L284 32 M291 25 L295 28 M18 55 l3 -4 M21 55 l2 -3 M296 55 l3 -4 M299 55 l2 -3'
    }
  ],
  slopes: [
    {
      kind: 'fill',
      d: 'M2 57 C 14 55 26 53 38 49 C 50 45 60 40 70 32 C 78 25 86 17 94 10 C 99 6 104 5 108 8 C 113 12 117 20 124 27 C 132 35 142 40 156 44 C 168 47 180 49 194 50 C 206 51 218 44 230 34 C 237 28 243 23 249 25 C 255 27 260 35 268 42 C 278 50 294 53 318 57 L318 60 L2 60 Z'
    },
    {
      kind: 'faint',
      d: 'M190 56 C 206 50 220 47 238 42 C 254 38 270 42 286 48 C 300 53 310 56 320 57'
    },
    {
      kind: 'ridge',
      d: 'M2 57 C 14 55 26 53 38 49 C 50 45 60 40 70 32 C 78 25 86 17 94 10 C 99 6 104 5 108 8 C 113 12 117 20 124 27 C 132 35 142 40 156 44 C 168 47 180 49 194 50 C 206 51 218 44 230 34 C 237 28 243 23 249 25 C 255 27 260 35 268 42 C 278 50 294 53 318 57'
    },
    {
      kind: 'hatch',
      d: 'M76 28 L82 29 M82 24 L87 25 M87 19 L92 20 M92 14 L97 15 M100 10 L104 17 M103 14 L107 21 M106 11 L110 18 M111 13 L115 22 M114 17 L119 26 M118 22 L123 31 M122 26 L128 35 M127 31 L133 39 M133 36 L140 43 M141 40 L149 46 M151 43 L159 48 M237 34 L233 40 M242 29 L238 35 M252 27 L256 34 M257 30 L262 37 M263 35 L269 41 M270 39 L277 46'
    },
    {
      kind: 'trail',
      dash: '2.2 2.4',
      d: 'M12 57 L44 52 L33 47 L62 43 L49 38 L77 34 L65 29 L88 24 L78 19 L97 12'
    },
    {
      kind: 'detail',
      d: 'M8 58 C 18 57 28 58 38 57 M152 58 C 164 57 176 58 188 57 M292 58 C 300 57 308 58 316 57 M288 55 l3 -4 M291 55 l2 -3'
    }
  ],
  load: [
    {
      kind: 'fill',
      d: 'M2 57 C 14 54 26 51 36 46 C 46 41 54 34 64 24 C 70 18 76 14 82 15 C 88 16 92 20 98 21 C 106 22 112 15 120 10 C 125 6 130 5 134 8 C 142 14 150 24 162 30 C 174 36 190 40 206 39 C 220 38 232 31 244 25 C 251 21 258 21 265 27 C 274 35 286 44 300 49 C 308 52 314 54 318 56 L318 60 L2 60 Z'
    },
    {
      kind: 'faint',
      d: 'M0 59 C 18 53 32 52 50 47 C 66 42 82 44 100 45 C 116 46 130 48 146 50 C 162 52 178 53 196 50 C 214 47 228 43 246 41 C 262 39 278 44 294 50 C 306 54 312 57 320 58'
    },
    {
      kind: 'ridge',
      d: 'M2 57 C 14 54 26 51 36 46 C 46 41 54 34 64 24 C 70 18 76 14 82 15 C 88 16 92 20 98 21 C 106 22 112 15 120 10 C 125 6 130 5 134 8 C 142 14 150 24 162 30 C 174 36 190 40 206 39 C 220 38 232 31 244 25 C 251 21 258 21 265 27 C 274 35 286 44 300 49 C 308 52 314 54 318 56'
    },
    {
      kind: 'hatch',
      d: 'M16 53 L24 50 M30 50 L38 47 M73 23 L69 30 M78 20 L75 27 M85 18 L88 25 M89 21 L93 28 M94 24 L98 31 M99 26 L104 33 M136 11 L139 19 M140 14 L144 23 M145 19 L150 28 M151 24 L156 33 M157 29 L163 37 M164 33 L171 41 M172 36 L180 44 M138 16 L136 24 M143 20 L140 28 M148 25 L145 33 M154 30 L151 38 M161 35 L158 42 M244 29 L240 36 M249 25 L245 32 M257 24 L261 31 M262 27 L267 35 M268 32 L274 38 M275 37 L282 43'
    },
    {
      kind: 'detail',
      d: 'M8 58 C 18 57 28 58 38 57 M108 58 C 120 57 132 58 144 57 M282 58 C 292 57 302 58 312 57 M16 56 l3 -4 M19 56 l2 -3 M298 56 l3 -4 M301 56 l2 -3 M208 14 q4 -4 8 0 q4 -4 8 0 M236 22 q3 -3 6 0 q3 -3 6 0 M190 24 q3 -3 6 0 q3 -3 6 0'
    }
  ]
}

const info = computed(() => {
  const current = props.track ?? {}

  return {
    ...normalizeDifficultyTrackFields(current),
    difficultyBreakdown: current.difficultyBreakdown ?? null
  }
})

const levelInfo = computed(() => difficultyLevelInfo(info.value.difficultyLevel))
const difficultyScore = computed(() => info.value.difficultyScore)
const hasDifficulty = computed(
  () => isFiniteNumber(difficultyScore.value) && Boolean(levelInfo.value)
)

const gradation = difficultyGradationText()
const levelRanges = DIFFICULTY_LEVELS.map((level) => ({
  key: level.key,
  label: level.label,
  range: level.scoreRange
}))

// Шкала сложности: сегменты уровней из общего модуля, без своих порогов
const scale = buildDifficultyScale()
const scaleColumns = scale.segments
  .map((segment) => `${Math.max(segment.width, 0.001)}fr`)
  .join(' ')
const markerPercent = computed(
  () => difficultyMarkerPercent(difficultyScore.value, scale.max) ?? 0
)
const scoreText = computed(() => formatMetricNumber(difficultyScore.value) ?? '')
const scoreWordText = computed(() => formatScoreWord(difficultyScore.value))

const breakdownRows = computed(() => {
  const current = props.track ?? {}
  const breakdown = info.value.difficultyBreakdown
  if (!breakdown) return []

  const data = info.value

  return [
    {
      key: 'effort',
      label: 'Километры-усилия',
      value: formatMetricValue(breakdown.effortKm, 'км') ?? '—',
      hint:
        `Длина ${formatMetricValue(current.distanceKm, 'км') ?? '—'} + набор ` +
        `${formatMetricValue(current.ascentM, 'м', { whole: true }) ?? '—'} / 100 = ` +
        `${formatMetricNumber(breakdown.effortKm) ?? '—'} км-усилий. ` +
        '100 м набора приравнены к 1 км горизонтали.'
    },
    {
      key: 'steep',
      label: 'Крутизна',
      value: `+${formatMetricNumber(breakdown.steepBonus) ?? '—'}`,
      hint:
        `Доля пути с уклоном круче ${DIFFICULTY_SLOPE.steepPct}% — ` +
        `${formatMetricPercent(data.steepSharePct) ?? 'нет данных'}. ` +
        `Круче ${DIFFICULTY_SLOPE.verySteepPct}% — ` +
        `${formatMetricPercent(data.steepShare35Pct) ?? 'нет данных'}. ` +
        'Каждые 10% такого пути дают +1 балл (максимум +10). ' +
        `Уклон считается на скользящем окне около ${DIFFICULTY_SLOPE.windowM} м.`
    },
    {
      key: 'altitude',
      label: 'Высота',
      value: `+${formatMetricNumber(breakdown.altitudeBonus) ?? '—'}`,
      hint:
        `Максимальная высота — ${formatMetricValue(data.maxElevationM, 'м', { whole: true }) ?? 'нет данных'}. ` +
        'За каждые 500 м выше 2500 м начисляется +2 балла.'
    },
    {
      key: 'descent',
      label: 'Крутые спуски',
      value: `+${formatMetricNumber(breakdown.descentBonus) ?? '—'}`,
      hint:
        `Доля пути со спуском круче ${DIFFICULTY_SLOPE.steepDescentPct}% — ` +
        `${formatMetricPercent(data.steepDescentSharePct) ?? 'нет данных'}. ` +
        'Каждые 10% такого пути дают +0,5 балла (максимум +5).'
    }
  ]
})

const reliefRows = computed(() => {
  const current = props.track ?? {}

  return [
    { key: 'distance', label: 'Длина', value: formatMetricValue(current.distanceKm, 'км') },
    {
      key: 'ascent',
      label: 'Набор высоты',
      value: formatMetricValue(current.ascentM, 'м', { whole: true })
    },
    {
      key: 'descent',
      label: 'Спуск',
      value: formatMetricValue(current.descentM, 'м', { whole: true })
    }
  ]
})

const slopeRows = computed(() => {
  const data = info.value

  return [
    { key: 'avg', label: 'Средний уклон', value: formatMetricPercent(data.avgSlopePct) },
    {
      key: 'max',
      label: 'Максимальный уклон',
      value: formatMetricPercent(data.maxSlopePct),
      warning: true
    },
    {
      key: 'steep',
      label: `Круче ${DIFFICULTY_SLOPE.steepPct}%`,
      value: formatMetricPercent(data.steepSharePct),
      warning: true
    }
  ]
})

const loadRows = computed(() => {
  const current = props.track ?? {}
  const data = info.value
  const rows = [
    {
      key: 'effort',
      label: 'Километры-усилия',
      value: formatMetricValue(data.difficultyBreakdown?.effortKm, 'км')
    },
    {
      key: 'ascentPerKm',
      label: 'Набор на километр',
      value: formatMetricValue(data.ascentPerKm, 'м/км')
    }
  ]

  // Время показываем, только если оно есть в метаданных. Оценку по Нейсмиту
  // не подставляем и пометку «(оценка)» не выводим
  const time = formatDurationMinutes(current.movingTimeMin)
  if (time) rows.push({ key: 'time', label: 'Время в пути', value: time })

  const kcal = Number(current.kcal)
  if (Number.isFinite(kcal) && kcal > 0) {
    rows.push({
      key: 'kcal',
      label: 'Калории',
      value: `≈ ${formatMetricValue(kcal, 'ккал', { whole: true })}`,
      note: 'Расчёт по ACSM, точность ±20–30%',
      hint: 'Оценка по формуле ACSM, точность ±20–30%, зависит от веса, рюкзака и рельефа.'
    })
  }

  return rows
})

const smallCards = computed(() => [
  { key: 'relief', title: 'Рельеф', icon: 'relief', rows: reliefRows.value },
  { key: 'slopes', title: 'Уклоны', icon: 'slopes', rows: slopeRows.value },
  { key: 'load', title: 'Нагрузка', icon: 'load', rows: loadRows.value }
])

const profile = computed(() => buildElevationProfile(props.segments))
const profilePoints = computed(() =>
  Array.isArray(profile.value?.points) ? profile.value.points : []
)
const hasProfileChart = computed(
  () => profile.value?.available === true && profilePoints.value.length > 1
)

// Итоги профиля: серверные метрики сложности, а если их нет — те же итоги,
// что посчитаны для графика профиля
const profileSummary = computed(() => {
  const data = info.value
  const stats = profile.value?.stats ?? null
  const serverMax = isFiniteNumber(data.maxElevationM) ? data.maxElevationM : null
  const serverMin = isFiniteNumber(data.minElevationM) ? data.minElevationM : null
  const maxM = serverMax ?? stats?.maxM ?? null
  const minM = serverMin ?? stats?.minM ?? null
  const rangeM =
    serverMax !== null && serverMin !== null
      ? data.elevationRangeM
      : maxM !== null && minM !== null
        ? Math.max(0, maxM - minM)
        : null

  return {
    max: formatMetricValue(maxM, 'м', { whole: true }),
    min: formatMetricValue(minM, 'м', { whole: true }),
    range: formatMetricValue(rangeM, 'м', { whole: true })
  }
})


const profileStats = computed(() => {
  const summary = profileSummary.value

  return [
    { key: 'max', label: 'Максимум', value: summary.max },
    { key: 'min', label: 'Минимум', value: summary.min },
    { key: 'range', label: 'Перепад', value: summary.range }
  ].filter((item) => item.value !== null)
})

const chartAriaLabel = computed(() => {
  const summary = profileSummary.value
  const parts = []
  if (summary.min) parts.push(`минимум ${summary.min}`)
  if (summary.max) parts.push(`максимум ${summary.max}`)
  if (summary.range) parts.push(`перепад ${summary.range}`)

  return parts.length ? `Профиль высот: ${parts.join(', ')}` : 'Профиль высот трека'
})

// Статичный график профиля высот на viewBox: без ResizeObserver и сторонних
// библиотек, чтобы карточка одинаково рисовалась на сервере и в браузере
const CHART = { width: 360, height: 150, left: 56, right: 10, top: 10, bottom: 12 }

const chart = computed(() => {
  if (!hasProfileChart.value) return null

  const points = profilePoints.value
  const elevations = points.map((point) => Number(point.elevationM)).filter(Number.isFinite)
  if (elevations.length < 2) return null

  const dataMin = Math.min(...elevations)
  const dataMax = Math.max(...elevations)
  const flat = !(dataMax > dataMin)
  const min = flat ? dataMin - 1 : dataMin
  const max = flat ? dataMax + 1 : dataMax
  const span = max - min
  const { width, left, right, top } = CHART
  const plotWidth = width - left - right
  const plotHeight = CHART.height - top - CHART.bottom
  const plotBottom = top + plotHeight
  const totalKm = Number(profile.value?.totalKm) > 0 ? Number(profile.value.totalKm) : 0

  const coords = points.map((point, index) => {
    const ratio =
      totalKm > 0 ? Number(point.distanceKm) / totalKm : index / (points.length - 1)
    const clamped = Math.min(1, Math.max(0, ratio))
    const elevation = Number(point.elevationM)

    return {
      x: Number((left + clamped * plotWidth).toFixed(2)),
      y: Number((top + ((max - elevation) / span) * plotHeight).toFixed(2))
    }
  })

  const line = coords
    .map((point, index) => `${index ? 'L' : 'M'}${point.x} ${point.y}`)
    .join(' ')
  const area = `${line} L${coords[coords.length - 1].x} ${plotBottom} L${coords[0].x} ${plotBottom} Z`

  const grid = [0, 1, 2, 3].map((index) => {
    const ratio = index / 3
    const y = Number((top + plotHeight * ratio).toFixed(2))

    return {
      key: index,
      y,
      textY: Number((y + 3.5).toFixed(2)),
      label: formatMetricNumber(max - span * ratio, { whole: true }) ?? ''
    }
  })

  const maxIndex = points.reduce(
    (best, point, index) =>
      Number(point.elevationM) > Number(points[best].elevationM) ? index : best,
    0
  )

  return {
    line,
    area,
    grid,
    start: coords[0],
    finish: coords[coords.length - 1],
    peak: coords[maxIndex]
  }
})
</script>


<template>
  <section class="tm-grid" :class="{ 'tm-grid--single': !hasDifficulty }" aria-label="Показатели трека">
      <article v-if="hasDifficulty" class="tm-card tm-card--difficulty">
        <header class="tm-card__head tm-card__head--difficulty">
          <div class="tm-card__title-wrap">
            <h2 class="tm-card__title">
              <svg class="tm-card__icon" viewBox="0 0 24 24" aria-hidden="true">
                <path v-for="(d, index) in ICONS.difficulty" :key="index" :d="d" />
              </svg>
              <span>Сложность маршрута</span>
            </h2>
            <span class="tm-info">
              <button
                type="button"
                class="tm-info__button"
                :aria-label="`Шкала сложности: ${gradation}`"
                :aria-describedby="tipId"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 11v6" />
                  <circle cx="12" cy="7.5" r="0.9" fill="currentColor" stroke="none" />
                </svg>
              </button>
              <span :id="tipId" class="tm-info__tip" role="tooltip">{{ gradation }}</span>
            </span>
          </div>

          <ul class="tm-ranges" aria-label="Пороги уровней сложности">
            <li v-for="level in levelRanges" :key="level.key" class="tm-ranges__item">
              <span class="tm-ranges__name">{{ level.label }}</span>
              <span class="tm-ranges__value">{{ level.range }}</span>
            </li>
          </ul>
        </header>

        <div class="tm-difficulty__main">
          <span class="tm-level">
            <span class="tm-level__bars" aria-hidden="true">
              <i
                v-for="level in DIFFICULTY_LEVELS"
                :key="level.key"
                class="tm-level__bar"
                :class="{ 'tm-level__bar--on': level.order <= levelInfo.order }"
              />
            </span>
            {{ levelInfo.label }}
          </span>
          <p class="tm-difficulty__score">
            <strong>{{ scoreText }}</strong>
            <span>{{ scoreWordText }}</span>
          </p>
        </div>

        <div class="tm-scale" aria-hidden="true">
          <div class="tm-scale__track">
            <div class="tm-scale__rail"></div>
            <span
              class="tm-scale__marker"
              :style="{ left: `clamp(7px, ${markerPercent}%, calc(100% - 7px))` }"
            ></span>
          </div>
          <div class="tm-scale__labels" :style="{ gridTemplateColumns: scaleColumns }">
            <span
              v-for="segment in scale.segments"
              :key="segment.key"
              class="tm-scale__label"
              :class="{ 'tm-scale__label--active': segment.key === levelInfo.key }"
            >
              {{ segment.label }}
            </span>
          </div>
        </div>

        <details v-if="breakdownRows.length" class="tm-breakdown">
          <summary class="tm-breakdown__summary">Из чего сложился балл</summary>
          <ul class="tm-breakdown__list">
            <li
              v-for="row in breakdownRows"
              :key="row.key"
              class="tm-breakdown__item"
              :title="row.hint"
            >
              <span>{{ row.label }}</span>
              <strong>{{ row.value }}</strong>
            </li>
          </ul>
        </details>

        <p class="tm-disclaimer">
          Оценка по профилю трека, не категория сложности. Учитываются длина, набор высоты,
          крутизна и доля крутых участков, высота над уровнем моря и крутые спуски. Точность
          зависит от качества GPS-высот в GPX.
        </p>
      </article>

      <article class="tm-card tm-card--elevation">
        <header class="tm-card__head">
          <h2 class="tm-card__title">
            <svg class="tm-card__icon" viewBox="0 0 24 24" aria-hidden="true">
              <path v-for="(d, index) in ICONS.elevation" :key="index" :d="d" />
            </svg>
            <span>Профиль высот</span>
          </h2>
          <a v-if="hasProfileChart" class="tm-card__more" href="#track-elevation">
            Подробнее
          </a>
        </header>


        <div class="tm-profile__body">
          <div v-if="hasProfileChart && chart" class="tm-chart">
            <svg
              class="tm-chart__svg"
              :viewBox="`0 0 ${CHART.width} ${CHART.height}`"
              preserveAspectRatio="xMidYMid meet"
              role="img"
              :aria-label="chartAriaLabel"
            >
              <defs>
                <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" class="tm-chart__stop-top" />
                  <stop offset="100%" class="tm-chart__stop-bottom" />
                </linearGradient>
              </defs>
              <g class="tm-chart__grid" aria-hidden="true">
                <template v-for="line in chart.grid" :key="line.key">
                  <line
                    :x1="CHART.left"
                    :x2="CHART.width - CHART.right"
                    :y1="line.y"
                    :y2="line.y"
                  />
                  <text
                    class="tm-chart__label"
                    :x="CHART.left - 6"
                    :y="line.textY"
                    text-anchor="end"
                  >
                    {{ line.label }}
                  </text>
                </template>
              </g>
              <path class="tm-chart__area" :d="chart.area" :fill="areaFill" />
              <path class="tm-chart__line" :d="chart.line" />
              <g class="tm-chart__markers" aria-hidden="true">
                <circle
                  class="tm-chart__marker tm-chart__marker--peak"
                  :cx="chart.peak.x"
                  :cy="chart.peak.y"
                  r="6"
                />
                <circle
                  class="tm-chart__marker tm-chart__marker--start"
                  :cx="chart.start.x"
                  :cy="chart.start.y"
                  r="4.2"
                />
                <circle
                  class="tm-chart__marker tm-chart__marker--finish"
                  :cx="chart.finish.x"
                  :cy="chart.finish.y"
                  r="4.2"
                />
              </g>
            </svg>
          </div>
          <p v-else class="tm-profile__empty">Профиль высот недоступен</p>

          <dl v-if="profileStats.length" class="tm-profile__stats">
            <div v-for="stat in profileStats" :key="stat.key" class="tm-profile__stat">
              <dt>{{ stat.label }}</dt>
              <dd>{{ stat.value }}</dd>
            </div>
          </dl>
        </div>
      </article>

      <article
        v-for="card in smallCards"
        :key="card.key"
        class="tm-card tm-card--small"
        :class="`tm-card--${card.key}`"
      >
          <div class="tm-card__content">
            <h2 class="tm-card__title">
              <svg class="tm-card__icon" viewBox="0 0 24 24" aria-hidden="true">
                <path v-for="(d, index) in ICONS[card.icon]" :key="index" :d="d" />
              </svg>
              <span>{{ card.title }}</span>
            </h2>
            <dl class="tm-metrics">
              <div
                v-for="row in card.rows"
                :key="row.key"
                class="tm-metric"
                :title="row.hint || undefined"
              >
                <dt class="tm-metric__label">{{ row.label }}</dt>
                <dd
                  class="tm-metric__value"
                  :class="{
                    'tm-metric__value--warning': row.warning,
                    'tm-metric__value--empty': !row.value
                  }"
                >
                  {{ row.value ?? 'нет данных' }}
                </dd>
                <span v-if="row.note" class="tm-metric__note">{{ row.note }}</span>
              </div>
            </dl>
          </div>
          <svg
            class="tm-card__mountains"
            viewBox="0 0 320 60"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              v-for="(shape, index) in MOUNTAIN_SKETCHES[card.key]"
              :key="index"
              :class="`tm-mountains__${shape.kind}`"
              :d="shape.d"
              :stroke-dasharray="shape.dash"
            />
          </svg>
        </article>
  </section>
</template>


<style scoped>
.tm-grid {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 14px;
  width: 100%;
  min-width: 0;
  color: var(--tm-forest);
  font-family: var(--f);
}

.tm-grid *,
.tm-grid *::before,
.tm-grid *::after {
  box-sizing: border-box;
}

.tm-card--difficulty,
.tm-card--elevation {
  grid-column: span 3;
}

.tm-grid--single .tm-card--elevation {
  grid-column: 1 / -1;
}

.tm-card {
  position: relative;
  min-width: 0;
  padding: 18px;
  border: 1px solid var(--tm-border);
  border-radius: var(--tm-radius);
  background: var(--tm-card);
  box-shadow: var(--tm-shadow);
  color: var(--tm-forest);
  animation: tm-rise 200ms ease-out;
}

.tm-card--difficulty:hover,
.tm-card--difficulty:focus-within {
  z-index: 2;
}

@keyframes tm-rise {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

.tm-card__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 16px;
}

.tm-card__head--difficulty {
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.tm-card__title-wrap {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.tm-card__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--tm-forest);
  font-size: 16px;
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.01em;
}

.tm-card__icon {
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tm-card__more {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  min-height: 28px;
  padding: 0 2px;
  color: var(--tm-forest);
  font-size: 12px;
  font-weight: 700;
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, var(--tm-forest) 35%, transparent);
  text-underline-offset: 3px;
  white-space: nowrap;
}

.tm-card__more:hover {
  text-decoration-color: var(--tm-forest);
}

.tm-card__more:focus-visible,
.tm-info__button:focus-visible,
.tm-breakdown__summary:focus-visible {
  outline: 3px solid var(--tm-forest);
  outline-offset: 2px;
  border-radius: 6px;
  box-shadow: 0 0 0 5px var(--tm-lime);
}

.tm-info {
  position: relative;
  display: inline-flex;
  flex: 0 0 auto;
}

.tm-info__button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--tm-ink-muted);
  cursor: help;
}

.tm-info__button svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}

.tm-info__button:hover {
  color: var(--tm-forest);
  background: color-mix(in srgb, var(--tm-forest) 6%, transparent);
}

.tm-info__tip {
  position: absolute;
  top: calc(100% + 6px);
  left: 50%;
  z-index: 3;
  width: max-content;
  max-width: min(280px, 64vw);
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--tm-forest);
  color: var(--tm-cream);
  font-size: 12px;
  line-height: 1.4;
  box-shadow: var(--tm-shadow);
  opacity: 0;
  visibility: hidden;
  transform: translate(-50%, -2px);
  transition: opacity 0.15s ease, transform 0.15s ease, visibility 0.15s;
  pointer-events: none;
}

.tm-info:hover .tm-info__tip,
.tm-info:focus-within .tm-info__tip {
  opacity: 1;
  visibility: visible;
  transform: translate(-50%, 0);
}

.tm-ranges {
  display: flex;
  flex-wrap: wrap;
  gap: 3px 10px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 11px;
  line-height: 1.35;
}

.tm-ranges__item {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  white-space: nowrap;
}

.tm-ranges__name {
  color: var(--tm-forest);
  font-weight: 600;
}

.tm-ranges__value {
  color: var(--tm-ink-muted);
}


.tm-difficulty__main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-bottom: 14px;
}

.tm-level {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  padding: 5px 11px 5px 9px;
  border: 1px solid color-mix(in srgb, var(--tm-forest) 28%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--tm-lime) 30%, var(--tm-card));
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
}

.tm-level__bars {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 14px;
}

.tm-level__bar {
  width: 3px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--tm-forest) 22%, transparent);
}

.tm-level__bar:nth-child(1) {
  height: 5px;
}

.tm-level__bar:nth-child(2) {
  height: 8px;
}

.tm-level__bar:nth-child(3) {
  height: 11px;
}

.tm-level__bar:nth-child(4) {
  height: 14px;
}

.tm-level__bar--on {
  background: var(--tm-forest);
}

.tm-difficulty__score {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 0;
  white-space: nowrap;
}

.tm-difficulty__score strong {
  font-size: 42px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
}

.tm-difficulty__score span {
  color: var(--tm-ink-muted);
  font-size: 13px;
  font-weight: 600;
}

.tm-scale {
  margin: 0 0 12px;
}

.tm-scale__track {
  position: relative;
  height: 16px;
  padding: 5px 0;
}

.tm-scale__rail {
  height: 6px;
  border-radius: 999px;
  background: var(--tm-scale);
  box-shadow: inset 0 0 0 1px var(--tm-border);
}

.tm-scale__marker {
  position: absolute;
  top: 1px;
  width: 14px;
  height: 14px;
  border: 2px solid var(--tm-card);
  border-radius: 50%;
  background: var(--tm-forest);
  box-shadow: 0 0 0 1px var(--tm-forest), 0 2px 6px rgba(16, 43, 39, 0.25);
  transform: translateX(-50%);
}

.tm-scale__labels {
  display: grid;
  margin-top: 4px;
  font-size: 11px;
  line-height: 1.25;
}

.tm-scale__label {
  min-width: 0;
  color: var(--tm-ink-muted);
  text-align: center;
  white-space: nowrap;
}

.tm-scale__label:first-child {
  text-align: left;
}

.tm-scale__label:last-child {
  text-align: right;
}

.tm-scale__label--active {
  color: var(--tm-forest);
  font-weight: 700;
}

.tm-breakdown {
  margin: 0 0 12px;
}

.tm-breakdown__summary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  color: var(--tm-forest);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  list-style: none;
}

.tm-breakdown__summary::-webkit-details-marker {
  display: none;
}

.tm-breakdown__summary::before {
  content: '';
  width: 6px;
  height: 6px;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: rotate(-45deg);
  transition: transform 0.15s ease;
}

.tm-breakdown[open] .tm-breakdown__summary::before {
  transform: rotate(45deg);
}

.tm-breakdown__list {
  display: grid;
  margin: 4px 0 0;
  padding: 4px 12px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--tm-forest) 4%, var(--tm-card));
  list-style: none;
}

.tm-breakdown__item {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 5px 0;
  border-bottom: 1px solid var(--tm-border);
  font-size: 12px;
  line-height: 1.35;
}

.tm-breakdown__item:last-child {
  border-bottom: 0;
}

.tm-breakdown__item span {
  color: var(--tm-ink-muted);
}

.tm-breakdown__item strong {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.tm-disclaimer {
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 11px;
  line-height: 1.45;
}


.tm-profile__body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.tm-chart {
  overflow: hidden;
  border-radius: var(--tm-radius-sm);
  background: linear-gradient(180deg, #fffdf7, var(--tm-card));
}

.tm-chart__svg {
  display: block;
  width: 100%;
  height: auto;
}

.tm-chart__grid line {
  stroke: var(--tm-grid);
  stroke-width: 1;
}

.tm-chart__label {
  fill: var(--tm-ink-muted);
  font-family: var(--f);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
}

.tm-chart__line {
  fill: none;
  stroke: var(--tm-forest);
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tm-chart__stop-top {
  stop-color: var(--tm-lime);
  stop-opacity: 0.55;
}

.tm-chart__stop-bottom {
  stop-color: var(--tm-lime);
  stop-opacity: 0.04;
}

.tm-chart__marker--peak {
  fill: var(--tm-lime);
  stroke: var(--tm-forest);
  stroke-width: 2;
}

.tm-chart__marker--start {
  fill: var(--tm-forest);
  stroke: var(--tm-card);
  stroke-width: 2;
}

.tm-chart__marker--finish {
  fill: var(--tm-coral);
  stroke: var(--tm-forest);
  stroke-width: 2;
}

.tm-profile__empty {
  margin: 0;
  padding: 28px 12px;
  border: 1px dashed var(--tm-border);
  border-radius: var(--tm-radius-sm);
  color: var(--tm-ink-muted);
  font-size: 13px;
  text-align: center;
}

.tm-profile__stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}

.tm-profile__stat {
  min-width: 0;
  padding: 9px 10px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--tm-forest) 4%, var(--tm-card));
}

.tm-profile__stat dt {
  color: var(--tm-ink-muted);
  font-size: 11px;
  line-height: 1.25;
}

.tm-profile__stat dd {
  margin: 2px 0 0;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}


.tm-card--small {
  grid-column: span 2;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 168px;
  padding: 16px 16px 0;
  overflow: hidden;
}

.tm-card__content {
  position: relative;
  z-index: 1;
}

.tm-card--small .tm-card__title {
  margin-bottom: 10px;
}

.tm-metrics {
  display: grid;
  margin: 0;
}

.tm-metric {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  column-gap: 8px;
  min-height: 34px;
  padding: 7px 0;
  border-bottom: 1px solid var(--tm-border);
}

.tm-metric:last-child {
  border-bottom: 0;
}

.tm-metric__label {
  color: var(--tm-ink-muted);
  font-size: 11.5px;
  line-height: 1.3;
}

.tm-metric__value {
  margin: 0;
  color: var(--tm-forest);
  font-size: 17px;
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.tm-metric__value--warning {
  color: var(--tm-warning);
}

.tm-metric__value--empty {
  color: var(--tm-ink-muted);
  font-size: 13px;
  font-weight: 600;
}

.tm-metric__note {
  grid-column: 2;
  margin-top: -1px;
  color: var(--tm-ink-muted);
  font-size: 10.5px;
  line-height: 1.3;
  text-align: right;
}

.tm-card__mountains {
  display: block;
  flex: 0 0 auto;
  width: calc(100% + 32px);
  height: 58px;
  margin: 8px -16px 0;
  color: var(--tm-forest);
}

.tm-card__mountains path {
  vector-effect: non-scaling-stroke;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tm-mountains__fill {
  fill: currentColor;
  fill-opacity: 0.05;
  stroke: none;
}

.tm-mountains__faint,
.tm-mountains__ridge,
.tm-mountains__hatch,
.tm-mountains__detail,
.tm-mountains__trail {
  fill: none;
  stroke: currentColor;
}

.tm-mountains__faint {
  stroke-width: 0.95;
  stroke-opacity: 0.24;
}

.tm-mountains__ridge {
  stroke-width: 1.25;
  stroke-opacity: 0.44;
}

.tm-mountains__hatch {
  stroke-width: 0.8;
  stroke-opacity: 0.26;
}

.tm-mountains__detail {
  stroke-width: 0.9;
  stroke-opacity: 0.3;
}

.tm-mountains__trail {
  stroke-width: 1.15;
  stroke-opacity: 0.38;
}

@media (hover: hover) {
  .tm-card {
    transition: transform 0.18s ease, box-shadow 0.18s ease;
  }

  .tm-card:hover {
    transform: translateY(-2px);
    box-shadow: 0 10px 24px rgba(16, 43, 39, 0.14);
  }

  .tm-card--difficulty:hover,
  .tm-card--difficulty:focus-within {
    transform: none;
  }
}

@media (max-width: 900px) {
  .tm-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .tm-card--difficulty,
  .tm-card--elevation,
  .tm-grid--single .tm-card--elevation,
  .tm-card--small {
    grid-column: auto;
  }

  .tm-card--small {
    min-height: 0;
  }
}

@media (max-width: 520px) {
  .tm-grid {
    gap: 12px;
  }

  .tm-card {
    padding: 15px;
  }

  .tm-card--small {
    padding: 15px 15px 0;
  }

  .tm-card__mountains {
    width: calc(100% + 30px);
    margin-right: -15px;
    margin-left: -15px;
  }

  .tm-difficulty__score strong {
    font-size: 36px;
  }

  .tm-scale__labels {
    font-size: 10px;
  }

  .tm-profile__stats {
    gap: 6px;
  }

  .tm-profile__stat {
    padding: 8px 7px;
  }

  .tm-profile__stat dd {
    font-size: 13px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tm-card {
    animation: none;
    transition: none;
  }

  .tm-card:hover {
    transform: none;
  }

  .tm-info__tip,
  .tm-breakdown__summary::before {
    transition: none;
  }
}
</style>

