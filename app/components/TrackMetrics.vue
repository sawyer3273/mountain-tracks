<script setup>
import { resolveCoverPhotoId } from '#shared/utils/trackCover'
import {
  DIFFICULTY_LEVELS,
  DIFFICULTY_SLOPE,
  difficultyGradationText,
  difficultyLevelInfo,
  normalizeDifficultyTrackFields
} from '#shared/utils/trackDifficulty'
import {
  buildDifficultyScale,
  difficultyMarkerPercent,
  formatDurationMinutes,
  formatMetricNumber,
  formatMetricPercent,
  formatMetricValue,
  formatScoreWord
} from '~/utils/trackMetricCards'

// Блок показателей трека: сложность, коллаж фото, рельеф, уклоны и нагрузка.
// Все числа берутся из уже посчитанных метрик трека и профиля высоты — своих
// формул здесь нет, меняется только представление.

const props = defineProps({
  track: { type: Object, default: null },
  // Сегменты трека [lon, lat, ele] — те же точки, что пришли на карту
  segments: { type: Array, default: () => [] },
  // Фото трека: до десяти первых показываются коллажем в карточке «Фотографии»
  photos: { type: Array, default: () => [] }
})

function isFiniteNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
}

const tipId = useId()

const ICONS = {
  difficulty: [
    'M3 19h18',
    'M4 19l6-11 4 6 2-3 4 8',
    'M10 8V3h5l-1.5 2.5L15 8h-5'
  ],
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

// Карандашный пейзаж для плейсхолдера карточки «Фотографии», когда к треку ещё
// нет снимков: тот же штриховой стиль, что у гор внизу карточек показателей
const PHOTO_PLACEHOLDER_SKETCH = [
  {
    kind: 'fill',
    d: 'M0 178 C 12 170 24 164 38 154 C 50 145 58 130 68 112 C 76 98 84 90 92 93 C 100 96 106 110 114 122 C 122 134 132 142 144 147 C 156 152 168 148 178 136 C 186 126 192 108 200 88 C 208 68 216 50 226 52 C 234 54 240 70 248 88 C 256 106 264 124 276 136 C 288 148 304 162 320 178 L320 180 L0 180 Z'
  },
  {
    kind: 'faint',
    d: 'M20 132 C 32 120 42 110 52 108 C 60 107 68 114 78 126 M150 118 C 164 100 176 82 188 74 C 198 68 206 76 216 90 C 228 106 244 118 262 124'
  },
  {
    kind: 'ridge',
    d: 'M0 178 C 12 170 24 164 38 154 C 50 145 58 130 68 112 C 76 98 84 90 92 93 C 100 96 106 110 114 122 C 122 134 132 142 144 147 C 156 152 168 148 178 136 C 186 126 192 108 200 88 C 208 68 216 50 226 52 C 234 54 240 70 248 88 C 256 106 264 124 276 136 C 288 148 304 162 320 178'
  },
  {
    kind: 'hatch',
    d: 'M104 106 L98 113 M110 116 L104 123 M118 127 L112 134 M126 137 L120 144 M136 144 L131 151 M147 149 L142 156 M74 104 L80 110 M69 112 L75 118 M62 126 L68 132 M55 137 L61 143 M48 146 L54 152 M202 84 L208 90 M207 72 L213 78 M212 60 L218 66 M234 66 L228 73 M240 78 L234 85 M246 90 L240 96 M252 100 L246 107 M258 112 L252 119 M266 124 L260 131 M276 136 L270 143 M288 148 L282 154'
  },
  {
    kind: 'trail',
    dash: '2.2 2.4',
    d: 'M246 176 L232 168 L240 158 L224 150 L232 140 L216 132 L224 122 L208 114 L214 104'
  },
  {
    kind: 'detail',
    d: 'M6 177 C 16 176 26 177 36 176 M256 176 C 268 175 280 176 292 175 M271 38 a11 11 0 1 0 22 0 a11 11 0 1 0 -22 0 M282 20 L282 15 M282 56 L282 61 M264 38 L259 38 M300 38 L305 38 M274 26 L270 22 M290 26 L294 22 M274 50 L270 54 M290 50 L294 54 M182 40 q4 -4 8 0 q4 -4 8 0 M204 52 q3 -3 6 0 q3 -3 6 0 M164 54 q3 -3 6 0 q3 -3 6 0 M16 176 L24 154 L32 176 M24 154 L20 164 M24 154 L28 164 M38 178 L45 160 L52 178 M45 160 L42 168 M45 160 L48 168'
  }
]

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

// Коллаж вместо карточки «Профиль высот»: первые десять фото трека,
// крупное — первое; клик открывает общий лайтбокс страницы
const collagePhotos = computed(() => props.photos.slice(0, 10))
const coverId = computed(() =>
  resolveCoverPhotoId(props.photos, props.track?.coverPhotoId || null)
)
const activePhoto = ref(null)

function openPhoto(photo) {
  activePhoto.value = photo
}

</script>


<template>
  <section
    class="tm-grid"
    :class="{ 'tm-grid--single': !hasDifficulty }"
    aria-label="Показатели трека"
  >
        <article class="tm-card tm-card--photos">
        <header class="tm-card__head">
          <h2 class="tm-card__title">
            <TrackBlockIcon name="photos" />
            <span>Фотографии</span>
            <span v-if="props.photos.length" class="tm-card__count">{{ props.photos.length }}</span>
          </h2>
        </header>

        <!-- Плейсхолдер вместо коллажа: у трека ещё нет фото, показываем рисунок гор,
             чтобы карточка не пропадала из сетки показателей -->
        <div v-if="!collagePhotos.length" class="tm-photos-placeholder">
          <svg
            class="tm-photos-placeholder__art"
            viewBox="0 0 320 180"
            preserveAspectRatio="xMidYMax meet"
            aria-hidden="true"
          >
            <path
              v-for="(shape, index) in PHOTO_PLACEHOLDER_SKETCH"
              :key="index"
              :class="`tm-mountains__${shape.kind}`"
              :d="shape.d"
              :stroke-dasharray="shape.dash"
            />
          </svg>
          <p class="tm-photos-placeholder__text">Фото к этому треку пока не добавлены</p>
        </div>

        <div v-else class="tm-collage" :class="`tm-collage--${collagePhotos.length}`">
          <button
            v-for="photo in collagePhotos"
            :key="photo.id"
            type="button"
            class="tm-collage__item"
            :aria-label="`Открыть фото${photo.caption ? `: ${photo.caption}` : ''}`"
            @click="openPhoto(photo)"
          >
            <img
              class="tm-collage__image"
              :src="photo.thumbUrl"
              :alt="photo.caption || 'Фото из трека'"
              loading="lazy"
              decoding="async"
            />
          </button>
        </div>

        <PhotoLightbox
          v-if="activePhoto"
          v-model:photo="activePhoto"
          :photos="props.photos"
          @close="activePhoto = null"
        />
      </article> 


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
.tm-card--photos {
  grid-column: span 3;
}

.tm-grid--single .tm-card--difficulty,
.tm-grid--single .tm-card--photos {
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

.tm-card__count {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--tm-lime);
  color: var(--tm-forest);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.4;
}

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


.tm-card--photos {
  display: flex;
  flex-direction: column;
}

.tm-collage {
  display: grid;
  flex: 1 1 auto;
  gap: 4px;
  min-height: 190px;
}

/* Сетка подстраивается под число фото: первое крупнее остальных, остальные
   добивают прямоугольник без пустых ячеек */
.tm-collage--1 {
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}

.tm-collage--2 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-rows: minmax(0, 1fr);
}

.tm-collage--2 .tm-collage__item:first-child {
  grid-column: span 2;
}

.tm-collage--3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-rows: repeat(2, minmax(0, 1fr));
}

.tm-collage--6 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-rows: repeat(3, minmax(0, 1fr));
}

.tm-collage--4,
.tm-collage--5 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-template-rows: repeat(2, minmax(0, 1fr));
}

.tm-collage--7,
.tm-collage--8,
.tm-collage--9 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-template-rows: repeat(3, minmax(0, 1fr));
}

.tm-collage--10 {
  grid-template-columns: repeat(5, minmax(0, 1fr));
  grid-template-rows: repeat(3, minmax(0, 1fr));
}

.tm-collage--3 .tm-collage__item:first-child,
.tm-collage--4 .tm-collage__item:first-child,
.tm-collage--5 .tm-collage__item:first-child,
.tm-collage--6 .tm-collage__item:first-child,
.tm-collage--7 .tm-collage__item:first-child,
.tm-collage--8 .tm-collage__item:first-child,
.tm-collage--9 .tm-collage__item:first-child,
.tm-collage--10 .tm-collage__item:first-child {
  grid-column: span 2;
  grid-row: span 2;
}

.tm-collage--4 .tm-collage__item:nth-child(2),
.tm-collage--7 .tm-collage__item:nth-child(2),
.tm-collage--8 .tm-collage__item:nth-child(2),
.tm-collage--7 .tm-collage__item:nth-child(5),
.tm-collage--10 .tm-collage__item:nth-child(8),
.tm-collage--10 .tm-collage__item:nth-child(9) {
  grid-column: span 2;
}

.tm-collage__item {
  position: relative;
  display: block;
  min-width: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--tm-border);
  border-radius: 12px;
  background: color-mix(in srgb, var(--tm-forest) 4%, var(--tm-card));
  cursor: zoom-in;
}

.tm-collage__item:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.tm-collage__image {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.2s ease;
}

.tm-collage__item:hover .tm-collage__image {
  transform: scale(1.03);
}

.tm-collage__cover {
  position: absolute;
  top: 6px;
  left: 6px;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--tm-lime);
  color: var(--tm-forest);
  font-size: 10px;
  font-weight: 700;
  line-height: 1.35;
  pointer-events: none;
}


/* Плейсхолдер карточки «Фотографии», когда к треку ещё не привязаны снимки:
   занимает то же место, что коллаж, и тянется по высоте карточки */
.tm-photos-placeholder {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  overflow: hidden;
  min-height: 190px;
  border: 1px solid var(--tm-border);
  border-radius: 12px;
  background: color-mix(in srgb, var(--tm-forest) 4%, var(--tm-card));
}

.tm-photos-placeholder__art {
  display: block;
  flex: 1 1 auto;
  width: 100%;
  min-height: 0;
  color: var(--tm-forest);
}

.tm-photos-placeholder__art path {
  vector-effect: non-scaling-stroke;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tm-photos-placeholder__text {
  margin: 0;
  padding: 8px 12px 10px;
  color: var(--tm-ink-muted);
  font-size: 12px;
  line-height: 1.4;
  text-align: center;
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
  .tm-card--photos,
  .tm-grid--single .tm-card--difficulty,
  .tm-grid--single .tm-card--photos,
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

  .tm-collage {
    gap: 3px;
    min-height: 160px;
  }

  .tm-photos-placeholder {
    min-height: 160px;
  }
}

@media (min-width: 901px) {
  .tm-grid--single .tm-collage,
  .tm-grid--single .tm-photos-placeholder {
    min-height: 280px;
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

