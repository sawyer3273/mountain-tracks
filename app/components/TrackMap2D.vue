<script setup>
// Двухмерная карта публичной страницы трека: одна линия на Leaflet, без списка,
// загрузки и редактора. Библиотека грузится динамически в onMounted, поэтому
// компонент работает только на клиенте под <ClientOnly>
import 'leaflet/dist/leaflet.css'

const props = defineProps({
  // Сегменты трека: [lon, lat, ele]
  segments: { type: Array, default: () => [] },
  name: { type: String, default: '' }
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

let map = null
let leaflet = null
let layerGroup = null
let hoverMarker = null
let resizeObserver = null
let bounds = null

function fitTrack() {
  if (!map || !bounds) return

  map.invalidateSize()
  map.fitBounds(bounds, { padding: FIT_PADDING, animate: false })
}

// Линия трека и маркеры. Отдельной функцией, потому что после админского
// «добавить обратный путь» точки приходят заново и карту нужно перерисовать
function drawTrack() {
  if (!map || !leaflet) return

  const L = leaflet

  if (layerGroup) map.removeLayer(layerGroup)
  layerGroup = L.layerGroup().addTo(map)
  clearPoint()

  const allPoints = []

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

// Точка под курсором профиля высоты: тот же маркер, что и на большой карте, —
// белая заливка и оранжевая обводка в цвет линии графика
function showPoint(point) {
  if (!map || !leaflet) return

  const lat = Number(point?.lat)
  const lon = Number(point?.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    clearPoint()

    return
  }

  const latLng = [lat, lon]

  if (hoverMarker) {
    hoverMarker.setLatLng(latLng)

    return
  }

  hoverMarker = leaflet
    .circleMarker(latLng, {
      radius: 7,
      color: '#d9480f',
      weight: 3,
      fillColor: '#ffffff',
      fillOpacity: 1,
      interactive: false
    })
    .addTo(map)
}

function clearPoint() {
  if (!hoverMarker) return

  hoverMarker.remove()
  hoverMarker = null
}

defineExpose({ showPoint, clearPoint })

// Точки изменились (например, админ добавил обратный путь): перерисовываем
// линию без перезагрузки страницы
watch(() => props.segments, () => {
  if (map) drawTrack()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  map?.remove()
  map = null
  leaflet = null
  layerGroup = null
  hoverMarker = null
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

@media (max-width: 700px) {
  .track-map2d {
    height: 300px;
  }
}
</style>
