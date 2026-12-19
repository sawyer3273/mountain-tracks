<script setup>
// Двухмерная карта публичной страницы трека: одна линия на Leaflet, без списка,
// загрузки и редактора. Библиотека грузится динамически в onMounted, поэтому
// компонент работает только на клиенте под <ClientOnly>
import 'leaflet/dist/leaflet.css'

const props = defineProps({
  // Сегменты трека: [lon, lat, ele]
  segments: { type: Array, default: () => [] },
  name: { type: String, default: '' },
  // Трек дополнен обратным путём: рисуем стрелки направления в обе стороны
  reverseAppended: { type: Boolean, default: false }
})

const mapEl = ref(null)
const state = ref('loading')
const errorMessage = ref('')

const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const TRACK_COLOR = '#ff4d00'
const CASING_COLOR = '#ffffff'
const FIT_PADDING = [24, 24]
// Где на маршруте ставим стрелки направления: на прямом пути вперёд, на
// обратной половине — назад (доли пройденной длины)
const ARROW_FRACTIONS = [
  { fraction: 0.25, flip: false },
  { fraction: 0.75, flip: true }
]

let map = null
let leaflet = null
let layerGroup = null
let resizeObserver = null
let bounds = null

function fitTrack() {
  if (!map || !bounds) return

  map.invalidateSize()
  map.fitBounds(bounds, { padding: FIT_PADDING, animate: false })
}

// Сторона света в градусах от севера между двумя точками [lat, lon]
function bearingDegrees([lat1, lon1], [lat2, lon2]) {
  const toRad = Math.PI / 180
  const phi1 = lat1 * toRad
  const phi2 = lat2 * toRad
  const deltaLon = (lon2 - lon1) * toRad
  const y = Math.sin(deltaLon) * Math.cos(phi2)
  const x =
    Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLon)

  return (Math.atan2(y, x) * 180) / Math.PI
}

// Стрелка направления на заданной доле длины маршрута. Межсегментные разрывы в
// длину не входят: стрелка стоит на реальном участке линии, а не на прыжке
function addDirectionArrow(L, latLngSegments, { fraction, flip }) {
  const legs = []
  let total = 0

  for (const points of latLngSegments) {
    for (let index = 1; index < points.length; index++) {
      const from = points[index - 1]
      const to = points[index]
      const length = L.latLng(from).distanceTo(to)
      if (!(length > 0)) continue

      legs.push({ from, to, start: total, length })
      total += length
    }
  }

  if (!(total > 0)) return

  const target = total * fraction
  const leg = legs.find((item) => target <= item.start + item.length) ?? legs[legs.length - 1]
  const ratio = Math.min(1, Math.max(0, (target - leg.start) / leg.length))
  const lat = leg.from[0] + (leg.to[0] - leg.from[0]) * ratio
  const lon = leg.from[1] + (leg.to[1] - leg.from[1]) * ratio
  const angle = bearingDegrees(leg.from, leg.to) + (flip ? 180 : 0)

  L.marker([lat, lon], {
    interactive: false,
    keyboard: false,
    icon: L.divIcon({
      className: 'track-map2d__arrow-wrap',
      html:
        `<span class="track-map2d__arrow" style="transform: rotate(${Math.round(angle)}deg)">` +
        '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">' +
        '<path d="M8 1.5 L14 13.5 L8 10.5 L2 13.5 Z" fill="#ff4d00" stroke="#ffffff" stroke-width="1.4"/>' +
        '</svg></span>',
      iconSize: [18, 18],
      iconAnchor: [9, 9]
    })
  }).addTo(layerGroup)
}

// Линия трека и маркеры. Отдельной функцией, потому что после админского
// «добавить обратный путь» точки приходят заново и карту нужно перерисовать
function drawTrack() {
  if (!map || !leaflet) return

  const L = leaflet

  if (layerGroup) map.removeLayer(layerGroup)
  layerGroup = L.layerGroup().addTo(map)

  const allPoints = []
  const latLngSegments = []

  for (const rawSegment of Array.isArray(props.segments) ? props.segments : []) {
    const latLngs = (Array.isArray(rawSegment) ? rawSegment : [])
      .filter(
        (point) =>
          Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
      )
      .map(([lon, lat]) => [lat, lon])

    if (latLngs.length < 2) continue

    L.polyline(latLngs, { color: CASING_COLOR, weight: 7, opacity: 0.9 }).addTo(layerGroup)
    L.polyline(latLngs, { color: TRACK_COLOR, weight: 4, opacity: 0.95 }).addTo(layerGroup)
    latLngSegments.push(latLngs)
    for (const point of latLngs) allPoints.push(point)
  }

  if (!allPoints.length) {
    bounds = null
    state.value = 'empty'
    return
  }

  const start = allPoints[0]
  const finish = allPoints[allPoints.length - 1]
  L.circleMarker(start, {
    radius: 6,
    color: '#ffffff',
    weight: 2,
    fillColor: '#2f9e44',
    fillOpacity: 1
  })
    .bindTooltip('Старт')
    .addTo(layerGroup)
  L.circleMarker(finish, {
    radius: 6,
    color: '#ffffff',
    weight: 2,
    fillColor: '#e03131',
    fillOpacity: 1
  })
    .bindTooltip('Финиш')
    .addTo(layerGroup)

  if (props.reverseAppended) {
    for (const arrow of ARROW_FRACTIONS) addDirectionArrow(L, latLngSegments, arrow)
  }

  bounds = L.latLngBounds(allPoints)
  fitTrack()
  state.value = 'ready'
}

onMounted(async () => {
  try {
    const { default: L } = await import('leaflet')
    if (!mapEl.value) return

    leaflet = L
    map = L.map(mapEl.value, {
      scrollWheelZoom: false,
      zoomControl: true,
      attributionControl: true
    }).setView([43.3499, 42.4453], 5)
    map.attributionControl.setPrefix(false)

    L.tileLayer(OSM_URL, { attribution: OSM_ATTRIBUTION }).addTo(map)

    if (typeof ResizeObserver !== 'undefined' && mapEl.value) {
      resizeObserver = new ResizeObserver(() => {
        map?.invalidateSize()
      })
      resizeObserver.observe(mapEl.value)
    }

    drawTrack()
  } catch (error) {
    state.value = 'error'
    errorMessage.value = error?.data?.message || 'Не удалось загрузить карту трека'
  }
})

// Точки или признак обратного пути изменились (например, админ добавил путь):
// перерисовываем линию без перезагрузки страницы
watch([() => props.segments, () => props.reverseAppended], () => {
  if (map) drawTrack()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  map?.remove()
  map = null
  leaflet = null
  layerGroup = null
  bounds = null
})
</script>

<template>
  <div class="track-map2d">
    <div
      ref="mapEl"
      class="track-map2d__canvas"
      role="img"
      :aria-label="name ? `Карта трека ${name}` : 'Карта трека'"
    />
    <p v-if="state === 'loading'" class="track-map2d__hint">Загружаем карту…</p>
    <p v-else-if="state === 'empty'" class="track-map2d__hint">В треке нет точек для карты</p>
    <p v-else-if="state === 'error'" class="track-map2d__hint track-map2d__hint--error" role="alert">
      {{ errorMessage }}
    </p>
  </div>
</template>

<style scoped>
.track-map2d {
  position: relative;
  height: 420px;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  border-radius: 16px;
  background: var(--surface-soft);
}

.track-map2d__canvas {
  width: 100%;
  height: 100%;
}

.track-map2d__hint {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 16px;
  background: color-mix(in srgb, var(--surface) 82%, transparent);
  color: var(--stone);
  font-size: 14px;
  text-align: center;
}

.track-map2d__hint--error {
  color: var(--danger);
}

/* Стрелки направления рисуются иконками Leaflet внутри контейнера карты,
   поэтому обращаемся к ним через :deep() */
.track-map2d :deep(.track-map2d__arrow-wrap) {
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
  pointer-events: none;
}

.track-map2d :deep(.track-map2d__arrow) {
  display: block;
  line-height: 0;
  transform-origin: center;
}

@media (max-width: 700px) {
  .track-map2d {
    height: 300px;
  }
}
</style>
