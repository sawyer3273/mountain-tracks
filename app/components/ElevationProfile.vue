<script setup>
import { DIFFICULTY_SLOPE } from '#shared/utils/trackDifficulty'
import { buildElevationProfile, steepProfileRuns } from '~/utils/elevationProfile'

// Профиль высоты трека на SVG: без сторонних библиотек для графиков.
// Сам график рисуется и на сервере (данные — обычные числа), а к window и
// ResizeObserver обращаемся только в onMounted.

const props = defineProps({
  // Сегменты трека [lon, lat, ele] — те же точки, что пришли на карту
  segments: { type: Array, default: () => [] },
  // Высота графика вместе с подписями осей, px
  height: { type: Number, default: 176 },
  // Цвет линии графика: у своего трека оранжевый, у чужого — синий, как линия на карте
  accent: { type: String, default: '#d9480f' },
  // Точки с комментариями: distanceM от начала трека и число комментариев.
  // По клику открывается панель обсуждения этой точки
  commentMarkers: { type: Array, default: () => [] },
  // Трек дополнен обратным путём: вторая половина профиля — это возврат
  reverseAppended: { type: Boolean, default: false }
})

// hover — точка под курсором (её показывает маркер на карте), leave — курсор ушёл.
// comment-click — нажали на маркер комментария рядом с отметкой
const emit = defineEmits(['hover', 'leave', 'comment-click'])

// Поля вокруг области графика: слева подписи высоты, снизу — дистанции
const PADDING = { top: 16, right: 16, bottom: 28, left: 46 }
// Ширина до первого измерения контейнера: дальше её даёт ResizeObserver
const DEFAULT_WIDTH = 640
// Сколько делений хотим на осях
const X_TICK_TARGET = 5
const Y_TICK_TARGET = 4
// Отступ подсказки от вертикальной линии и размеры её плашки
const TOOLTIP_GAP = 12
const TOOLTIP_HEIGHT = 22
const TOOLTIP_PADDING = 8
// Средняя ширина символа в подписях: нужна, чтобы плашка подсказки не вылезла за график
const CHAR_WIDTH = 6.8
// Цвет заливки по умолчанию — тот же оранжевый, что у линии своего трека
const DEFAULT_ACCENT = '#d9480f'

// #rrggbb → rgba(...): заливка под линией — это тот же цвет линии с прозрачностью,
// поэтому цвет графика задаётся одним параметром
function withAlpha(hex, alpha) {
  const value = String(hex ?? '').replace('#', '')
  const full = value.length === 3 ? value.split('').map((char) => char + char).join('') : value

  if (!/^[0-9a-f]{6}$/i.test(full)) return `rgba(217, 72, 15, ${alpha})`

  const int = Number.parseInt(full, 16)

  return `rgba(${(int >> 16) & 255}, ${(int >> 8) & 255}, ${int & 255}, ${alpha})`
}

const distanceFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const heightFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const tickFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

const wrapperEl = ref(null)
const svgEl = ref(null)
const chartWidth = ref(DEFAULT_WIDTH)
// Индекс точки под курсором; null — курсора на графике нет
const hoverIndex = ref(null)

let resizeObserver = null

const profile = computed(() => buildElevationProfile(props.segments))

// Цвета графика: линия и точка — accent, заливка под линией — он же с прозрачностью.
// Передаём их CSS-переменными на корень компонента, чтобы scoped-стили остались
// в одном месте, а чужой трек рисовался своим синим цветом
const chartStyle = computed(() => {
  const accent = props.accent || DEFAULT_ACCENT

  return {
    '--elevation-accent': accent,
    '--elevation-area': withAlpha(accent, 0.16)
  }
})

function formatMeters(value) {
  return Number.isFinite(value) ? `${heightFormat.format(Math.round(value))} м` : '—'
}

// Область графика внутри viewBox: оси, линия и подсказка живут здесь
const plot = computed(() => {
  const left = PADDING.left
  const right = Math.max(left + 40, chartWidth.value - PADDING.right)
  const top = PADDING.top
  const bottom = Math.max(top + 40, props.height - PADDING.bottom)

  return { left, right, top, bottom, width: right - left, height: bottom - top }
})

// Диапазон оси Y с запасом сверху и снизу: линия не должна липнуть к краям.
// У плоского трека запас фиксированный, иначе график выродился бы в полосу
const domain = computed(() => {
  const values = profile.value.points.map((point) => point.elevationM)
  if (!values.length) return { min: 0, max: 1 }

  const min = Math.min(...values)
  const max = Math.max(...values)
  const pad = Math.max(10, (max - min) * 0.1)

  return { min: min - pad, max: max + pad }
})

// Точки в координатах SVG
const plotPoints = computed(() => {
  const { left, right, top, bottom } = plot.value
  const { points, totalKm } = profile.value
  const spanX = Math.max(totalKm, 1e-6)
  const spanY = Math.max(domain.value.max - domain.value.min, 1e-6)

  return points.map((point) => ({
    ...point,
    x: left + (point.distanceKm / spanX) * (right - left),
    y: bottom - ((point.elevationM - domain.value.min) / spanY) * (bottom - top)
  }))
})

const linePath = computed(() =>
  plotPoints.value
    .map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`)
    .join(' ')
)

// Крутые участки: те же окно и порог, что в оценке сложности. Отрезки идут
// поверх линии другим цветом, поэтому подъём читается без наведения
const steepPaths = computed(() => {
  const runs = steepProfileRuns(profile.value.points)
  if (!runs.length) return []

  const { left, right, top, bottom } = plot.value
  const { totalKm } = profile.value
  const spanX = Math.max(totalKm, 1e-6)
  const spanY = Math.max(domain.value.max - domain.value.min, 1e-6)

  return runs.map((run) =>
    run
      .map((point, index) => {
        const x = left + (point.distanceKm / spanX) * (right - left)
        const y = bottom - ((point.elevationM - domain.value.min) / spanY) * (bottom - top)

        return `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`
      })
      .join(' ')
  )
})

// Обратный путь: вторая половина трека — это возврат длиной в первую половину,
// поэтому границу проводим по середине дистанции и затеняем правую часть
const reverseSplit = computed(() => {
  const { totalKm, available } = profile.value
  if (!props.reverseAppended || !available || !(totalKm > 0)) return null

  const { left, right, top, bottom } = plot.value
  const x = left + (right - left) / 2

  return { x, width: right - x, top, height: bottom - top }
})

// Заливка под линией: та же линия плюс подъём по низу графика
const areaPath = computed(() => {
  const points = plotPoints.value
  if (!points.length) return ''

  const bottom = plot.value.bottom
  const first = points[0]
  const last = points[points.length - 1]

  return `${linePath.value} L${last.x.toFixed(1)},${bottom} L${first.x.toFixed(1)},${bottom} Z`
})

// «Круглые» деления оси: шаг 1, 2, 2,5, 5 или 10 умножить на 10^n. Иначе подписи
// выглядели бы как 0, 1,7, 3,4, 5,1 — по ним не прочитать расстояние
function axisTicks(min, max, target) {
  const span = max - min
  if (!(span > 0)) return []

  const rough = span / target
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10]
    .map((factor) => factor * power)
    .find((value) => value >= rough)

  if (!step) return []

  const ticks = []
  const first = Math.ceil(min / step - 1e-9) * step

  for (let value = first; value <= max + step * 1e-9; value += step) {
    // Округляем до шага: 0.30000000000000004 в подписях не нужен. Прибавление нуля
    // превращает -0 (его даёт Math.ceil от крошечного отрицательного числа) в обычный 0:
    // без этого первая подпись оси выглядела бы как «-0»
    ticks.push(Math.round(value / step) * step + 0)
  }

  return ticks
}

const xTicks = computed(() => {
  const { totalKm } = profile.value
  const { left, right } = plot.value
  if (!(totalKm > 0)) return []

  const ticks = axisTicks(0, totalKm, X_TICK_TARGET)

  return ticks.map((value, index) => {
    // Единица измерения — у последнего деления: отдельная подпись «км» спорила бы с ним
    const last = index === ticks.length - 1

    return {
      value,
      x: left + (value / totalKm) * (right - left),
      label: last ? `${distanceFormat.format(value)} км` : distanceFormat.format(value),
      anchor: last ? 'end' : 'middle'
    }
  })
})

const yTicks = computed(() => {
  const { min, max } = domain.value
  const { top, bottom } = plot.value
  const span = Math.max(max - min, 1e-6)

  return axisTicks(min, max, Y_TICK_TARGET).map((value) => ({
    value,
    y: bottom - ((value - min) / span) * (bottom - top),
    label: tickFormat.format(value)
  }))
})

// Точка под курсором
const hover = computed(() => plotPoints.value[hoverIndex.value] ?? null)

// Маркеры комментариев на графике: x — по distanceM от начала трека, y — по
// ближайшей точке профиля. Несколько комментариев на одной отметке — один маркер
const commentMarkersOnPlot = computed(() => {
  const markers = Array.isArray(props.commentMarkers) ? props.commentMarkers : []
  const points = plotPoints.value
  const { left, right, top, bottom } = plot.value
  const { totalKm, available } = profile.value

  if (!available || !(totalKm > 0) || !points.length) return []

  return markers
    .map((marker) => {
      const distanceM = Number(marker?.distanceM)
      const count = Math.trunc(Number(marker?.count))
      if (!Number.isFinite(distanceM) || distanceM < 0 || !(count > 0)) return null

      const km = Math.min(distanceM / 1000, totalKm)
      const x = left + (km / totalKm) * (right - left)
      let nearest = points[0]

      for (const point of points) {
        if (Math.abs(point.distanceKm - km) < Math.abs(nearest.distanceKm - km)) nearest = point
      }

      const badgeY = Math.max(top + 12, Math.min(bottom - 12, nearest.y - 18))

      return {
        ...marker,
        key: marker.pointKey || marker.key || `${marker.lat},${marker.lon}`,
        count,
        x,
        y: nearest.y,
        badgeY
      }
    })
    .filter(Boolean)
})

// Подсказка «5,2 км · 1 840 м»: держим её у точки, но не даём вылезти за график
const tooltip = computed(() => {
  const point = hover.value
  if (!point) return null

  const text = `${distanceFormat.format(point.distanceKm)} км · ${formatMeters(point.elevationM)}`
  const width = Math.round(text.length * CHAR_WIDTH) + TOOLTIP_PADDING * 2
  const fits = point.x + TOOLTIP_GAP + width <= chartWidth.value - 4
  const x = fits ? point.x + TOOLTIP_GAP : point.x - TOOLTIP_GAP - width
  const y = Math.min(Math.max(point.y - 32, plot.value.top), plot.value.bottom - TOOLTIP_HEIGHT)

  return { text, width, x: Math.max(4, x), y }
})

// Ближайшая по X точка: курсор обычно стоит между точками графика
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

  // touchmove приносит координаты в touches, mousemove — в самом событии
  const source = event.touches?.[0] ?? event
  const clientX = source?.clientX
  if (!Number.isFinite(clientX)) return

  // Ширина viewBox и ширина на экране могут разойтись на кадр — считаем масштаб
  const x = ((clientX - rect.left) / rect.width) * chartWidth.value
  const index = nearestIndexAtX(Math.min(Math.max(x, plot.value.left), plot.value.right))
  const point = plotPoints.value[index]
  if (!point) return

  hoverIndex.value = index

  // Хвост подсказки нужен карте: по нему двигается маркер на линии трека
  emit('hover', { lat: point.lat, lon: point.lon, distanceKm: point.distanceKm })
}

function onPointerLeave() {
  if (hoverIndex.value === null) return

  hoverIndex.value = null
  emit('leave')
}

// Обратная связь от карты: курсор на линии трека — подсвечиваем ближайшую точку
// профиля. Маркер на карте здесь не нужен, курсор и так на ней
function highlightNearest(latLng) {
  const lat = Number(latLng?.lat)
  const lon = Number(latLng?.lng ?? latLng?.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return

  const points = profile.value.points
  let best = null
  let bestDistance = Infinity

  for (let i = 0; i < points.length; i++) {
    const distance = (points[i].lat - lat) ** 2 + (points[i].lon - lon) ** 2
    if (distance >= bestDistance) continue

    bestDistance = distance
    best = i
  }

  hoverIndex.value = best
}

function clearHighlight() {
  hoverIndex.value = null
}

defineExpose({ highlightNearest, clearHighlight })

// Ширину графика берём у самого SVG: viewBox и экран совпадают, поэтому подписи
// не растягиваются — в отличие от preserveAspectRatio="none"
function syncWidth() {
  const measured = Math.round(svgEl.value?.clientWidth || wrapperEl.value?.clientWidth || 0)
  if (measured > 0) chartWidth.value = measured
}

// Сменили трек — подсказка от прежнего трека больше не актуальна
watch(
  () => props.segments,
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

  // График исчез (трек сняли с карты) — маркер на карте тоже должен уйти
  if (hoverIndex.value !== null) emit('leave')
})
</script>

<template>
  <section class="elevation" :style="chartStyle" aria-label="Профиль высоты трека">
    <p v-if="!profile.available" class="elevation__empty">В треке нет данных о высоте</p>

    <template v-else>
      <div ref="wrapperEl" class="elevation__chart">
        <svg
          ref="svgEl"
          class="elevation__svg"
          :viewBox="`0 0 ${chartWidth} ${height}`"
          :width="chartWidth"
          :height="height"
          role="img"
          aria-label="Высота трека по расстоянию"
          @mousemove="onPointerMove"
          @mouseleave="onPointerLeave"
          @touchstart="onPointerMove"
          @touchmove="onPointerMove"
          @touchend="onPointerLeave"
          @touchcancel="onPointerLeave"
        >
          <!-- Сетка по делениям высоты: по ней проще оценить подъём на глаз -->
          <line
            v-for="tick in yTicks"
            :key="`grid-${tick.value}`"
            class="elevation__grid"
            :x1="plot.left"
            :x2="plot.right"
            :y1="tick.y"
            :y2="tick.y"
          />

          <!-- Обратный путь: правая половина графика — это возврат по тому же
               маршруту с тем же рельефом, затеняем её и подписываем -->
          <template v-if="reverseSplit">
            <rect
              class="elevation__reverse-shade"
              :x="reverseSplit.x"
              :y="reverseSplit.top"
              :width="reverseSplit.width"
              :height="reverseSplit.height"
            />
            <line
              class="elevation__reverse-edge"
              :x1="reverseSplit.x"
              :x2="reverseSplit.x"
              :y1="reverseSplit.top"
              :y2="reverseSplit.top + reverseSplit.height"
            />
          </template>

          <path class="elevation__area" :d="areaPath" />
          <path class="elevation__line" :d="linePath" />
          <path
            v-for="(path, index) in steepPaths"
            :key="`steep-${index}`"
            class="elevation__steep"
            :d="path"
          />

          <text
            v-if="reverseSplit"
            class="elevation__reverse-label"
            :x="reverseSplit.x + reverseSplit.width / 2"
            :y="reverseSplit.top + 12"
            text-anchor="middle"
          >
            Обратный путь
          </text>

          <!-- Ось X: деления в километрах, единица измерения — у последнего -->
          <line
            class="elevation__axis"
            :x1="plot.left"
            :x2="plot.right"
            :y1="plot.bottom"
            :y2="plot.bottom"
          />
          <text
            v-for="tick in xTicks"
            :key="`x-${tick.value}`"
            class="elevation__tick"
            :x="tick.x"
            :y="plot.bottom + 18"
            :text-anchor="tick.anchor"
          >
            {{ tick.label }}
          </text>

          <!-- Ось Y: деления в метрах, «м» — подпись оси -->
          <text
            v-for="tick in yTicks"
            :key="`y-${tick.value}`"
            class="elevation__tick"
            :x="plot.left - 8"
            :y="tick.y + 4"
            text-anchor="end"
          >
            {{ tick.label }}
          </text>
          <text class="elevation__unit" x="8" :y="plot.top - 5">м</text>

          <!-- Маркеры комментариев на отметках профиля: клик открывает обсуждение -->
          <g
            v-for="marker in commentMarkersOnPlot"
            :key="`comment-${marker.key}`"
            class="elevation__comment"
            role="button"
            tabindex="0"
            :aria-label="`Комментарии к точке: ${marker.count}`"
            @click.stop="emit('comment-click', marker)"
            @keydown.enter.prevent="emit('comment-click', marker)"
            @keydown.space.prevent="emit('comment-click', marker)"
          >
            <line
              class="elevation__comment-line"
              :x1="marker.x"
              :x2="marker.x"
              :y1="marker.badgeY + 9"
              :y2="marker.y"
            />
            <circle
              class="elevation__comment-dot"
              :cx="marker.x"
              :cy="marker.badgeY"
              r="9"
            />
            <text
              class="elevation__comment-text"
              :x="marker.x"
              :y="marker.badgeY + 4"
              text-anchor="middle"
            >
              {{ marker.count }}
            </text>
          </g>

          <!-- Точка под курсором: вертикальная линия, точка на профиле и подсказка -->
          <g v-if="hover && tooltip">
            <line
              class="elevation__cursor"
              :x1="hover.x"
              :x2="hover.x"
              :y1="plot.top"
              :y2="plot.bottom"
            />
            <circle class="elevation__point" :cx="hover.x" :cy="hover.y" r="4" />
            <g :transform="`translate(${tooltip.x}, ${tooltip.y})`">
              <rect
                class="elevation__tooltip-bg"
                :width="tooltip.width"
                :height="TOOLTIP_HEIGHT"
                rx="6"
              />
              <text class="elevation__tooltip-text" x="8" y="15">{{ tooltip.text }}</text>
            </g>
          </g>
        </svg>
      </div>

      <p v-if="steepPaths.length" class="elevation__legend">
        <span class="elevation__legend-swatch" aria-hidden="true"></span>
        Участки круче {{ DIFFICULTY_SLOPE.steepPct }}%
      </p>

      <dl class="elevation__totals">
        <div class="elevation__total">
          <dt>Набор высоты</dt>
          <dd>{{ formatMeters(profile.stats.ascentM) }}</dd>
        </div>
        <div class="elevation__total">
          <dt>Спуск</dt>
          <dd>{{ formatMeters(profile.stats.descentM) }}</dd>
        </div>
        <div class="elevation__total">
          <dt>Максимум</dt>
          <dd>{{ formatMeters(profile.stats.maxM) }}</dd>
        </div>
        <div class="elevation__total">
          <dt>Минимум</dt>
          <dd>{{ formatMeters(profile.stats.minM) }}</dd>
        </div>
      </dl>
    </template>
  </section>
</template>

<style scoped>
/* Профиль высоты стоит под картой: ширина — по контейнеру, высота графика задана в px */
.elevation {
  display: flex;
  flex-direction: column;
  gap: 6px;
  /* Высота задана графиком: в колонке карты блок не должен сжиматься */
  flex: none;
  min-width: 0;
  font-family: var(--f);
  -webkit-font-smoothing: antialiased;
}

.elevation__chart {
  min-width: 0;
  padding: 4px 4px 0;
  border: 1px solid var(--line);
  border-radius: var(--r);
  background: var(--surface);
}

.elevation__svg {
  display: block;
  width: 100%;
  overflow: visible;
  /* Вертикальный скролл страницы пальцем по графику оставляем: подсказка просто
     следует за пальцем, а прокрутка не блокируется */
  touch-action: pan-y;
}

/* Линия трека того же цвета, что и на карте, заливка под ней — полупрозрачная.
   Цвет приходит из карты: свой трек — оранжевый, чужой — синий */
.elevation__line {
  fill: none;
  stroke: var(--elevation-accent, #d9480f);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.elevation__area {
  fill: var(--elevation-area, rgba(217, 72, 15, 0.16));
  stroke: none;
}

/* Крутые подъёмы и спуски: поверх основной линии, чтобы их было видно и на
   оранжевом своём треке, и на синем чужом */
.elevation__steep {
  fill: none;
  stroke: var(--danger);
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}

/* Обратный путь на профиле: правая половина под лёгким затемнением, граница —
   пунктиром. Подпись лежит поверх заливки, но под линией не мешает наведению */
.elevation__reverse-shade {
  fill: color-mix(in srgb, var(--stone) 9%, transparent);
  pointer-events: none;
}

.elevation__reverse-edge {
  stroke: var(--topo);
  stroke-width: 1;
  stroke-dasharray: 4 4;
  pointer-events: none;
}

.elevation__reverse-label {
  fill: var(--stone);
  font-size: 10px;
  font-weight: 700;
  pointer-events: none;
}

.elevation__legend {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 0 4px;
  color: var(--stone);
  font-size: 11px;
  line-height: 1.3;
}

.elevation__legend-swatch {
  width: 18px;
  height: 3px;
  flex: 0 0 auto;
  border-radius: 999px;
  background: var(--danger);
}

.elevation__grid {
  stroke: var(--line-soft);
  stroke-width: 1;
}

.elevation__axis {
  stroke: var(--topo);
  stroke-width: 1;
}

.elevation__tick,
.elevation__unit {
  fill: var(--stone);
  font-size: 11px;
}

/* Курсор на графике: вертикальная линия и точка на профиле */
.elevation__cursor {
  stroke: var(--stone);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.elevation__point {
  fill: var(--surface);
  stroke: var(--elevation-accent, #d9480f);
  stroke-width: 2.5;
}

.elevation__tooltip-bg {
  fill: color-mix(in srgb, var(--night) 90%, transparent);
}

.elevation__tooltip-text {
  fill: var(--paper);
  font-size: 12px;
  font-weight: 700;
}

/* Маркер комментария на профиле: коралловый кружок с числом и линия к отметке */
.elevation__comment {
  cursor: pointer;
}

.elevation__comment-line {
  stroke: var(--topo);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.elevation__comment-dot {
  fill: var(--coral);
  stroke: var(--surface);
  stroke-width: 1.5;
}

.elevation__comment-text {
  fill: var(--night);
  font-size: 10px;
  font-weight: 800;
  pointer-events: none;
}

.elevation__comment:hover .elevation__comment-dot {
  fill: var(--lime);
}

.elevation__comment:focus-visible {
  outline: none;
}

.elevation__comment:focus-visible .elevation__comment-dot {
  stroke: var(--night);
  stroke-width: 2.5;
}

.elevation__empty {
  margin: 0;
  padding: 12px 14px;
  border: 1px dashed var(--line);
  border-radius: var(--r);
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 13px;
}

.elevation__totals {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 20px;
  margin: 0;
  padding: 12px 16px;
  border: 1px solid var(--line);
  border-radius: var(--r);
  background: var(--surface);
}

.elevation__total {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 0;
}

.elevation__total dt {
  color: var(--stone);
  font-size: 13px;
}

.elevation__total dd {
  margin: 0;
  color: var(--night);
  font-size: 16px;
  font-weight: 700;
}

@media (max-width: 600px) {
  .elevation__totals {
    gap: 4px 14px;
    padding: 8px 10px;
  }

  .elevation__tick,
  .elevation__unit {
    font-size: 10px;
  }
}
</style>
