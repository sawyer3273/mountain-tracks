<script setup>
import { axisTicks } from '~/utils/chartScale'

// Профиль высоты одного трека в колонке сравнения. Оси общие для обоих треков
// (domain: min, max, maxKm), поэтому колонки A и B читаются как одна картина.
// Библиотек для графиков не нужно: SVG, как в ElevationProfile.vue.
const props = defineProps({
  // Результат buildElevationProfile: available, points (distanceKm, elevationM, lat, lon)
  profile: { type: Object, default: () => ({ available: false, points: [] }) },
  // Общие оси: { min, max, maxKm }
  domain: { type: Object, required: true },
  side: { type: String, default: 'a' },
  color: { type: String, default: 'currentColor' },
  height: { type: Number, default: 184 },
  ariaLabel: { type: String, default: 'Профиль высоты трека' }
})

// hover — точка под курсором (её показывает маркер на общей карте), leave — ушёл
const emit = defineEmits(['hover', 'leave'])

const PADDING = { top: 16, right: 14, bottom: 26, left: 46 }
const DEFAULT_WIDTH = 420
const X_TICK_TARGET = 5
const Y_TICK_TARGET = 4
const TOOLTIP_GAP = 10
const TOOLTIP_HEIGHT = 22
const TOOLTIP_PADDING = 8
const CHAR_WIDTH = 6.8

const distanceFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const heightFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

const wrapperEl = ref(null)
const svgEl = ref(null)
const chartWidth = ref(DEFAULT_WIDTH)
const hoverIndex = ref(null)

let resizeObserver = null

const available = computed(
  () =>
    props.profile?.available === true &&
    Array.isArray(props.profile.points) &&
    props.profile.points.length > 1
)

const plot = computed(() => {
  const left = PADDING.left
  const right = Math.max(left + 40, chartWidth.value - PADDING.right)
  const top = PADDING.top
  const bottom = Math.max(top + 40, props.height - PADDING.bottom)

  return { left, right, top, bottom }
})

const plotPoints = computed(() => {
  if (!available.value) return []

  const { left, right, top, bottom } = plot.value
  const { min, max, maxKm } = props.domain
  const spanX = Math.max(maxKm, 1e-6)
  const spanY = Math.max(max - min, 1e-6)

  return props.profile.points.map((point) => ({
    ...point,
    x: left + (point.distanceKm / spanX) * (right - left),
    y: bottom - ((point.elevationM - min) / spanY) * (bottom - top)
  }))
})

const linePath = computed(() =>
  plotPoints.value
    .map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`)
    .join(' ')
)

const areaPath = computed(() => {
  const points = plotPoints.value
  if (!points.length) return ''

  const bottom = plot.value.bottom
  const first = points[0]
  const last = points[points.length - 1]

  return `${linePath.value} L${last.x.toFixed(1)},${bottom} L${first.x.toFixed(1)},${bottom} Z`
})

const xTicks = computed(() => {
  const { left, right } = plot.value
  const { maxKm } = props.domain
  if (!(maxKm > 0)) return []

  const ticks = axisTicks(0, maxKm, X_TICK_TARGET)

  return ticks.map((value, index) => {
    const last = index === ticks.length - 1

    return {
      value,
      x: left + (value / maxKm) * (right - left),
      label: last ? `${distanceFormat.format(value)} км` : distanceFormat.format(value),
      anchor: last ? 'end' : 'middle'
    }
  })
})

const yTicks = computed(() => {
  const { top, bottom } = plot.value
  const { min, max } = props.domain
  const span = Math.max(max - min, 1e-6)

  return axisTicks(min, max, Y_TICK_TARGET).map((value) => ({
    value,
    y: bottom - ((value - min) / span) * (bottom - top),
    label: heightFormat.format(value)
  }))
})

const hoverPoint = computed(() => plotPoints.value[hoverIndex.value] ?? null)

// Подсказка «5,2 км · 1 840 м»: у точки, но не за краем графика
const tooltip = computed(() => {
  const point = hoverPoint.value
  if (!point) return null

  const text = `${distanceFormat.format(point.distanceKm)} км · ${heightFormat.format(Math.round(point.elevationM))} м`
  const width = Math.round(text.length * CHAR_WIDTH) + TOOLTIP_PADDING * 2
  const fits = point.x + TOOLTIP_GAP + width <= chartWidth.value - 4
  const x = fits ? point.x + TOOLTIP_GAP : point.x - TOOLTIP_GAP - width
  const y = Math.min(Math.max(point.y - 32, plot.value.top), plot.value.bottom - TOOLTIP_HEIGHT)

  return { text, width, x: Math.max(4, x), y }
})

function nearestIndexAtX(x) {
  const points = plotPoints.value
  if (!points.length) return null

  let low = 0
  let high = points.length - 1

  while (low < high) {
    const mid = (low + high) >> 1
    if (points[mid].x < x) low = mid + 1
    else high = mid
  }

  const right = points[low]
  const left = points[low - 1]

  return left && Math.abs(left.x - x) <= Math.abs(right.x - x) ? low - 1 : low
}

function onPointerMove(event) {
  const points = plotPoints.value
  const rect = svgEl.value?.getBoundingClientRect()
  if (!points.length || !rect || !rect.width) return

  const source = event.touches?.[0] ?? event
  const clientX = source?.clientX
  if (!Number.isFinite(clientX)) return

  const x = ((clientX - rect.left) / rect.width) * chartWidth.value
  const index = nearestIndexAtX(Math.min(Math.max(x, plot.value.left), plot.value.right))
  const point = plotPoints.value[index]
  if (!point) return

  hoverIndex.value = index
  emit('hover', {
    side: props.side,
    lat: point.lat,
    lon: point.lon,
    distanceKm: point.distanceKm
  })
}

function onPointerLeave() {
  if (hoverIndex.value === null) return

  hoverIndex.value = null
  emit('leave')
}

// Ширину берём у самого SVG: viewBox и экран совпадают, подписи не растягиваются
function syncWidth() {
  const measured = Math.round(svgEl.value?.clientWidth || wrapperEl.value?.clientWidth || 0)
  if (measured > 0) chartWidth.value = measured
}

// Данные сменились (выбрали другие треки) — старая подсказка не актуальна
watch(
  () => props.profile,
  () => {
    hoverIndex.value = null
  }
)

onMounted(() => {
  syncWidth()

  if (typeof ResizeObserver === 'function' && wrapperEl.value) {
    resizeObserver = new ResizeObserver(syncWidth)
    resizeObserver.observe(wrapperEl.value)
  } else {
    window.addEventListener('resize', syncWidth)
  }
})

onBeforeUnmount(() => {
  if (resizeObserver) resizeObserver.disconnect()

  resizeObserver = null
  window.removeEventListener('resize', syncWidth)

  if (hoverIndex.value !== null) emit('leave')
})
</script>

<template>
  <div class="compare-profile">
    <p v-if="!available" class="compare-profile__empty">В треке нет данных о высоте</p>
    <div v-else ref="wrapperEl" class="compare-profile__chart">
      <svg
        ref="svgEl"
        class="compare-profile__svg"
        :viewBox="`0 0 ${chartWidth} ${height}`"
        :width="chartWidth"
        :height="height"
        role="img"
        :aria-label="ariaLabel"
        @mousemove="onPointerMove"
        @mouseleave="onPointerLeave"
        @touchstart="onPointerMove"
        @touchmove="onPointerMove"
        @touchend="onPointerLeave"
        @touchcancel="onPointerLeave"
      >
        <line
          v-for="tick in yTicks"
          :key="`grid-${tick.value}`"
          class="compare-profile__grid"
          :x1="plot.left"
          :x2="plot.right"
          :y1="tick.y"
          :y2="tick.y"
        />

        <path class="compare-profile__area" :d="areaPath" :fill="color" />
        <path class="compare-profile__line" :d="linePath" :stroke="color" />

        <line
          class="compare-profile__axis"
          :x1="plot.left"
          :x2="plot.right"
          :y1="plot.bottom"
          :y2="plot.bottom"
        />
        <text
          v-for="tick in xTicks"
          :key="`x-${tick.value}`"
          class="compare-profile__tick"
          :x="tick.x"
          :y="plot.bottom + 17"
          :text-anchor="tick.anchor"
        >
          {{ tick.label }}
        </text>
        <text
          v-for="tick in yTicks"
          :key="`y-${tick.value}`"
          class="compare-profile__tick"
          :x="plot.left - 8"
          :y="tick.y + 4"
          text-anchor="end"
        >
          {{ tick.label }}
        </text>

        <template v-if="hoverPoint">
          <line
            class="compare-profile__cursor"
            :x1="hoverPoint.x"
            :x2="hoverPoint.x"
            :y1="plot.top"
            :y2="plot.bottom"
          />
          <circle
            class="compare-profile__dot"
            :cx="hoverPoint.x"
            :cy="hoverPoint.y"
            r="4.5"
            :stroke="color"
          />
        </template>

        <g v-if="tooltip">
          <rect
            class="compare-profile__tooltip"
            :x="tooltip.x"
            :y="tooltip.y"
            :width="tooltip.width"
            :height="TOOLTIP_HEIGHT"
            rx="8"
          />
          <text
            class="compare-profile__tooltip-text"
            :x="tooltip.x + TOOLTIP_PADDING"
            :y="tooltip.y + 15"
          >
            {{ tooltip.text }}
          </text>
        </g>
      </svg>
    </div>
  </div>
</template>

<style scoped>
.compare-profile__empty {
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 13px;
  line-height: 1.45;
}

.compare-profile__chart {
  width: 100%;
}

.compare-profile__svg {
  display: block;
  width: 100%;
  height: auto;
  touch-action: pan-y;
  user-select: none;
}

.compare-profile__grid {
  stroke: var(--tm-grid);
  stroke-width: 1;
}

.compare-profile__axis {
  stroke: color-mix(in srgb, var(--tm-forest) 24%, transparent);
  stroke-width: 1;
}

.compare-profile__area {
  fill-opacity: 0.14;
  stroke: none;
}

.compare-profile__line {
  fill: none;
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.compare-profile__tick {
  fill: var(--tm-ink-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.compare-profile__cursor {
  stroke: color-mix(in srgb, var(--tm-forest) 35%, transparent);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.compare-profile__dot {
  fill: #ffffff;
  stroke-width: 2.5;
}

.compare-profile__tooltip {
  fill: var(--tm-forest);
}

.compare-profile__tooltip-text {
  fill: var(--tm-card);
  font-size: 11px;
  font-weight: 700;
}
</style>

