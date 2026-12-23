<script setup>
import { axisTicks } from '~/utils/chartScale'

// Один SVG-график для блока «Аналитика». Библиотек для графиков не нужно, а к
// window и ResizeObserver обращаемся только в onMounted. Данные приходят
// готовыми из shared/utils/trackAnalytics.js, здесь только геометрия.

const props = defineProps({
  // Форма графика: bars — столбцы от нуля, diverging — столбцы вверх/вниз
  // от нуля
  kind: { type: String, required: true },
  // Набор данных из buildAnalytics: charts.effortByKm, climbByKm
  chart: { type: Object, default: () => ({}) },
  // Высота графика вместе с подписями осей, px
  height: { type: Number, default: 168 },
  // Что изображено на графике: для screen reader вместо картинки
  ariaLabel: { type: String, default: '' }
})

// hover — точка под курсором (её показывает маркер на карте), leave — курсор ушёл
const emit = defineEmits(['hover', 'leave'])

// Поля вокруг области графика: слева подписи значений, снизу — дистанции
const PADDING = { top: 16, right: 12, bottom: 26, left: 42 }
// Ширина до первого измерения контейнера: дальше её даёт ResizeObserver
const DEFAULT_WIDTH = 520
const X_TICK_TARGET = 5
const Y_TICK_TARGET = 4
// Отступ подсказки от курсора и размеры её плашки
const TOOLTIP_GAP = 12
const TOOLTIP_HEIGHT = 22
const TOOLTIP_PADDING = 8
const CHAR_WIDTH = 6.8

const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const wholeFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

const wrapperEl = ref(null)
const svgEl = ref(null)
const chartWidth = ref(DEFAULT_WIDTH)
// Индекс точки под курсором; null — курсора на графике нет
const hoverIndex = ref(null)

let resizeObserver = null

// Область графика внутри viewBox: оси, линии и подсказка живут здесь
const plot = computed(() => {
  const left = PADDING.left
  const right = Math.max(left + 40, chartWidth.value - PADDING.right)
  const top = PADDING.top
  const bottom = Math.max(top + 40, props.height - PADDING.bottom)

  return { left, right, top, bottom, width: right - left, height: bottom - top }
})

function formatSignedMeters(value) {
  if (!Number.isFinite(value)) return '—'

  const rounded = Math.round(value)
  if (rounded === 0) return '0 м'

  const sign = rounded > 0 ? '+' : '−'
  return `${sign}${wholeFormat.format(Math.abs(rounded))} м`
}

function emptyView() {
  return {
    ready: false,
    unit: '',
    xTicks: [],
    yTicks: [],
    baselineY: null,
    meanY: null,
    bars: [],
    hoverItems: []
  }
}

function valueTicks(yMin, yMax, yOf) {
  return axisTicks(yMin, yMax, Y_TICK_TARGET).map((value) => ({
    value,
    y: yOf(value),
    label: wholeFormat.format(value)
  }))
}

// Подписи категориальной оси: прореживаем, чтобы они не налезали друг на друга,
// и стараемся показать последний столбец
function categoryTicks(bins, centerXOf, plotWidth) {
  const step = Math.max(1, Math.ceil(bins.length / 6))
  const ticks = []

  for (let index = 0; index < bins.length; index += step) {
    ticks.push({
      value: bins[index].key,
      x: centerXOf(index),
      label: String(bins[index].label ?? index),
      anchor: 'middle'
    })
  }

  const lastIndex = bins.length - 1
  const lastTick = ticks[ticks.length - 1]
  if (
    lastIndex > 0 &&
    lastTick.value !== bins[lastIndex].key &&
    centerXOf(lastIndex) - lastTick.x >= plotWidth * 0.12
  ) {
    ticks.push({
      value: bins[lastIndex].key,
      x: centerXOf(lastIndex),
      label: String(bins[lastIndex].label ?? lastIndex),
      anchor: 'middle'
    })
  }

  // Крайние подписи не должны вылезать за область графика
  const { left, right } = plot.value
  return ticks.map((tick) => ({
    ...tick,
    x: Math.min(Math.max(tick.x, left + 10), right - 14)
  }))
}

// Столбцы от нуля: усилие по километрам. Пунктир — среднее на столбец
function barsView() {
  const bins = Array.isArray(props.chart?.bins) ? props.chart.bins : []
  if (!bins.length) return emptyView()

  const { left, right, top, bottom } = plot.value
  const maxValue = Math.max(0, ...bins.map((bin) => Number(bin.effortKm) || 0))
  const domainMax = Math.max(1, maxValue * 1.15)
  const yOf = (value) => bottom - (value / domainMax) * (bottom - top)
  const stepX = (right - left) / bins.length
  const barWidth = Math.max(4, stepX * 0.62)

  const bars = []
  const hoverItems = []

  bins.forEach((bin, index) => {
    const centerX = left + stepX * (index + 0.5)
    const value = Number(bin.effortKm) || 0
    const y = yOf(value)

    bars.push({
      key: bin.key,
      tone: null,
      x: centerX - barWidth / 2,
      y,
      width: barWidth,
      height: Math.max(0, bottom - y)
    })
    hoverItems.push({
      x: centerX,
      y,
      distanceKm: (Number(bin.startKm) + Number(bin.endKm)) / 2,
      text: `${bin.rangeLabel ?? bin.label} · ${numberFormat.format(value)} км-усилий`
    })
  })

  const mean = Number(props.chart.mean)
  const meanY = Number.isFinite(mean) && mean > 0 ? yOf(mean) : null

  return {
    ready: true,
    unit: 'км',
    xTicks: categoryTicks(bins, (index) => left + stepX * (index + 0.5), right - left),
    yTicks: valueTicks(0, domainMax, yOf),
    baselineY: bottom,
    meanY,
    bars,
    hoverItems
  }
}

// Набор вверх и спуск вниз от нулевой линии: по одному столбцу на километр
function divergingView() {
  const bins = Array.isArray(props.chart?.bins) ? props.chart.bins : []
  if (!bins.length) return emptyView()

  const { left, right, top, bottom } = plot.value
  const maxUp = Math.max(0, ...bins.map((bin) => Number(bin.ascentM) || 0))
  const maxDown = Math.max(0, ...bins.map((bin) => Number(bin.descentM) || 0))
  const topValue = Math.max(10, Math.ceil(maxUp * 1.12))
  const bottomValue = Math.max(10, Math.ceil(maxDown * 1.12))
  const yOf = (value) => bottom - ((value + bottomValue) / (topValue + bottomValue)) * (bottom - top)
  const baselineY = yOf(0)
  const stepX = (right - left) / bins.length
  const barWidth = Math.max(4, stepX * 0.62)

  const bars = []
  const hoverItems = []

  bins.forEach((bin, index) => {
    const centerX = left + stepX * (index + 0.5)
    const ascent = Number(bin.ascentM) || 0
    const descent = Number(bin.descentM) || 0

    if (ascent > 0) {
      const y = yOf(ascent)
      bars.push({
        key: `${bin.key}-up`,
        tone: 'up',
        x: centerX - barWidth / 2,
        y,
        width: barWidth,
        height: Math.max(0, baselineY - y)
      })
    }

    if (descent > 0) {
      const y = yOf(-descent)
      bars.push({
        key: `${bin.key}-down`,
        tone: 'down',
        x: centerX - barWidth / 2,
        y: baselineY,
        width: barWidth,
        height: Math.max(0, y - baselineY)
      })
    }

    hoverItems.push({
      x: centerX,
      y: ascent > 0 ? yOf(ascent) : descent > 0 ? yOf(-descent) : baselineY,
      distanceKm: (Number(bin.startKm) + Number(bin.endKm)) / 2,
      text:
        `${bin.rangeLabel ?? bin.label} · ${formatSignedMeters(ascent)} / ` +
        formatSignedMeters(-descent)
    })
  })

  return {
    ready: true,
    unit: 'м',
    xTicks: categoryTicks(bins, (index) => left + stepX * (index + 0.5), right - left),
    yTicks: valueTicks(-bottomValue, topValue, yOf),
    baselineY,
    meanY: null,
    bars,
    hoverItems
  }
}

const view = computed(() => {
  if (props.kind === 'bars') return barsView()
  if (props.kind === 'diverging') return divergingView()

  return emptyView()
})

// Точка под курсором и её подсказка
const hoverItem = computed(() => view.value.hoverItems[hoverIndex.value] ?? null)

const tooltip = computed(() => {
  const item = hoverItem.value
  if (!item) return null

  const width = Math.round(item.text.length * CHAR_WIDTH) + TOOLTIP_PADDING * 2
  const fits = item.x + TOOLTIP_GAP + width <= chartWidth.value - 4
  const x = fits ? item.x + TOOLTIP_GAP : item.x - TOOLTIP_GAP - width
  const y = Math.min(Math.max(item.y - 32, plot.value.top), plot.value.bottom - TOOLTIP_HEIGHT)

  return { text: item.text, width, x: Math.max(4, x), y }
})

// Ближайшая по X точка: курсор обычно стоит между точками графика
function nearestIndexAtX(items, x) {
  if (!items.length) return null

  let low = 0
  let high = items.length - 1

  while (low < high) {
    const mid = (low + high) >> 1
    if (items[mid].x < x) low = mid + 1
    else high = mid
  }

  const right = items[low]
  const left = items[low - 1]

  return left && Math.abs(left.x - x) <= Math.abs(right.x - x) ? low - 1 : low
}

function onPointerMove(event) {
  const items = view.value.hoverItems
  const rect = svgEl.value?.getBoundingClientRect()
  if (!items.length || !rect || !rect.width) return

  // touchmove приносит координаты в touches, mousemove — в самом событии
  const source = event.touches?.[0] ?? event
  const clientX = source?.clientX
  if (!Number.isFinite(clientX)) return

  // Ширина viewBox и ширина на экране могут разойтись на кадр — считаем масштаб
  const x = ((clientX - rect.left) / rect.width) * chartWidth.value
  const clamped = Math.min(Math.max(x, plot.value.left), plot.value.right)
  const index = nearestIndexAtX(items, clamped)
  const item = items[index]
  if (!item) return

  hoverIndex.value = index

  // Хвост подсказки нужен карте: по нему двигается маркер на линии трека
  emit('hover', { distanceKm: item.distanceKm })
}

function onPointerLeave() {
  if (hoverIndex.value === null) return

  hoverIndex.value = null
  emit('leave')
}

// Ширину графика берём у самого SVG: viewBox и экран совпадают, поэтому подписи
// не растягиваются — в отличие от preserveAspectRatio="none"
function syncWidth() {
  const measured = Math.round(svgEl.value?.clientWidth || wrapperEl.value?.clientWidth || 0)
  if (measured > 0) chartWidth.value = measured
}

// Сменили график или данные — подсказка от прежнего больше не актуальна
watch(
  () => [props.kind, props.chart],
  () => {
    hoverIndex.value = null
  }
)

onMounted(() => {
  syncWidth()

  // Ширина меняется вместе с окном, панелями и списком треков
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

  // График исчез — маркер на карте тоже должен уйти
  if (hoverIndex.value !== null) emit('leave')
})
</script>

<template>
  <div ref="wrapperEl" class="analytics-chart">
    <svg
      v-if="view.ready"
      ref="svgEl"
      class="analytics-chart__svg"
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
      <!-- Сетка по делениям оси Y -->
      <line
        v-for="tick in view.yTicks"
        :key="`grid-${tick.value}`"
        class="analytics-chart__grid"
        :x1="plot.left"
        :x2="plot.right"
        :y1="tick.y"
        :y2="tick.y"
      />

      <!-- Столбцы: усилие по километрам и набор/спуск -->
      <rect
        v-for="bar in view.bars"
        :key="bar.key"
        class="analytics-chart__bar"
        :class="bar.tone ? `analytics-chart__bar--${bar.tone}` : null"
        :x="bar.x"
        :y="bar.y"
        :width="bar.width"
        :height="bar.height"
        rx="2"
      />

      <!-- Среднее по столбцам усилий -->
      <line
        v-if="view.meanY !== null"
        class="analytics-chart__mean"
        :x1="plot.left"
        :x2="plot.right"
        :y1="view.meanY"
        :y2="view.meanY"
      />

      <!-- Ось X и нулевая линия -->
      <line
        class="analytics-chart__axis"
        :x1="plot.left"
        :x2="plot.right"
        :y1="plot.bottom"
        :y2="plot.bottom"
      />
      <line
        v-if="view.baselineY !== null && Math.abs(view.baselineY - plot.bottom) > 1"
        class="analytics-chart__zero"
        :x1="plot.left"
        :x2="plot.right"
        :y1="view.baselineY"
        :y2="view.baselineY"
      />

      <text
        v-for="tick in view.xTicks"
        :key="`x-${tick.value}`"
        class="analytics-chart__tick"
        :x="tick.x"
        :y="plot.bottom + 16"
        :text-anchor="tick.anchor"
      >
        {{ tick.label }}
      </text>

      <text
        v-for="tick in view.yTicks"
        :key="`y-${tick.value}`"
        class="analytics-chart__tick"
        :x="plot.left - 7"
        :y="tick.y + 4"
        text-anchor="end"
      >
        {{ tick.label }}
      </text>
      <text class="analytics-chart__unit" x="4" :y="plot.top - 4">{{ view.unit }}</text>

      <!-- Точка под курсором: вертикальная линия, точка и подсказка -->
      <g v-if="hoverItem && tooltip">
        <line
          class="analytics-chart__cursor"
          :x1="hoverItem.x"
          :x2="hoverItem.x"
          :y1="plot.top"
          :y2="plot.bottom"
        />
        <circle class="analytics-chart__point" :cx="hoverItem.x" :cy="hoverItem.y" r="3.5" />
        <g :transform="`translate(${tooltip.x}, ${tooltip.y})`">
          <rect
            class="analytics-chart__tooltip-bg"
            :width="tooltip.width"
            :height="TOOLTIP_HEIGHT"
            rx="6"
          />
          <text class="analytics-chart__tooltip-text" x="8" y="15">{{ tooltip.text }}</text>
        </g>
      </g>
    </svg>
  </div>
</template>

<style scoped>
/* График живёт в карточке блока «Аналитика»: ширина — по контейнеру,
   высота задана в px, цвета — общие токены страницы трека */
.analytics-chart {
  min-width: 0;
}

.analytics-chart__svg {
  display: block;
  width: 100%;
  overflow: visible;
  /* Вертикальный скролл страницы пальцем по графику оставляем */
  touch-action: pan-y;
}

.analytics-chart__grid {
  stroke: var(--tm-grid);
  stroke-width: 1;
}

.analytics-chart__axis,
.analytics-chart__zero {
  stroke: var(--tm-grid);
  stroke-width: 1;
}

.analytics-chart__tick,
.analytics-chart__unit {
  fill: var(--tm-ink-muted);
  font-size: 10px;
}

.analytics-chart__bar {
  fill: var(--tm-lime);
  stroke: var(--tm-forest);
  stroke-width: 1;
}

.analytics-chart__bar--down {
  fill: color-mix(in srgb, var(--tm-forest) 34%, transparent);
  stroke-opacity: 0.55;
}

.analytics-chart__mean {
  stroke: var(--tm-forest);
  stroke-width: 1.4;
  stroke-dasharray: 4 4;
  opacity: 0.55;
}

.analytics-chart__cursor {
  stroke: var(--tm-ink-muted);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.analytics-chart__point {
  fill: var(--tm-card);
  stroke: var(--tm-forest);
  stroke-width: 2.2;
}

.analytics-chart__tooltip-bg {
  fill: var(--tm-forest);
}

.analytics-chart__tooltip-text {
  fill: var(--tm-cream);
  font-size: 11px;
  font-weight: 700;
}
</style>
