<script setup>
import { gpx as gpxToGeoJSON } from '@tmcw/togeojson'
// CSS Leaflet подключаем статически — это безопасно и для SSR (обрабатывается сборщиком)
import 'leaflet/dist/leaflet.css'

// Эльбрус (западная вершина)
const ELBRUS_CENTER = [43.3499, 42.4453]
const DEFAULT_ZOOM = 8

const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

const TRACK_STYLE = { color: '#d9480f', weight: 4, opacity: 0.9 }
const FIT_PADDING = [24, 24]
// Колебания высотомера меньше этого значения считаем шумом и не суммируем в набор высоты
const ELEVATION_NOISE_M = 1
const EARTH_RADIUS_KM = 6371.0088

const mapEl = ref(null)
const fileInputEl = ref(null)
const isLoading = ref(false)
const errorMessage = ref('')
const stats = ref(null)

let map = null
let leaflet = null
let trackLayer = null

const metersFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const kilometersFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
})

const distanceLabel = computed(() =>
  stats.value ? `${kilometersFormat.format(stats.value.distanceKm)} км` : ''
)
const ascentLabel = computed(() =>
  stats.value ? `${metersFormat.format(stats.value.ascentM)} м` : ''
)

function openFileDialog() {
  fileInputEl.value?.click()
}

function toRadians(degrees) {
  return (degrees * Math.PI) / 180
}

// Расстояние между двумя точками [lon, lat, ele] по формуле гаверсинусов
function segmentDistanceKm([lon1, lat1], [lon2, lat2]) {
  const dLat = toRadians(lat2 - lat1)
  const dLon = toRadians(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)))
}

// Достаём координаты всех линейных геометрий из GeoJSON, который вернул togeojson
function collectSegments(featureCollection) {
  const segments = []

  for (const feature of featureCollection.features ?? []) {
    const geometry = feature?.geometry
    if (!geometry) continue

    if (geometry.type === 'LineString') {
      segments.push(geometry.coordinates)
    } else if (geometry.type === 'MultiLineString') {
      segments.push(...geometry.coordinates)
    }
  }

  return segments.filter((segment) => Array.isArray(segment) && segment.length > 1)
}

function calculateStats(segments) {
  let distanceKm = 0
  let ascentM = 0

  for (const segment of segments) {
    let referenceEle = null

    for (let i = 0; i < segment.length; i++) {
      const point = segment[i]

      if (i > 0) distanceKm += segmentDistanceKm(segment[i - 1], point)

      const elevation = point[2]
      if (!Number.isFinite(elevation)) continue

      if (referenceEle === null) {
        referenceEle = elevation
        continue
      }

      const diff = elevation - referenceEle
      if (diff >= ELEVATION_NOISE_M) {
        ascentM += diff
        referenceEle = elevation
      } else if (diff <= -ELEVATION_NOISE_M) {
        referenceEle = elevation
      }
    }
  }

  return { distanceKm, ascentM }
}

function clearTrack() {
  if (trackLayer) {
    trackLayer.remove()
    trackLayer = null
  }
}

function drawTrack(segments) {
  if (!map || !leaflet) return

  clearTrack()

  const latLngSegments = segments.map((segment) => segment.map(([lon, lat]) => [lat, lon]))

  trackLayer = leaflet
    .layerGroup(latLngSegments.map((latLngs) => leaflet.polyline(latLngs, TRACK_STYLE)))
    .addTo(map)

  // Сдвигаем и масштабируем карту так, чтобы трек был виден целиком
  map.fitBounds(leaflet.latLngBounds(latLngSegments.flat()), { padding: FIT_PADDING })
}

async function syncMapSize() {
  // Блок со статистикой меняет высоту карты, поэтому пересчитываем размер контейнера
  await nextTick()
  map?.invalidateSize()
}

async function onFileChange(event) {
  const [file] = event.target.files ?? []
  // Сбрасываем input, чтобы повторный выбор того же файла снова вызывал change
  event.target.value = ''

  if (!file) return

  errorMessage.value = ''
  isLoading.value = true

  try {
    const xml = new DOMParser().parseFromString(await file.text(), 'text/xml')

    if (xml.querySelector('parsererror')) {
      throw new Error('Не удалось разобрать файл: это не корректный GPX')
    }

    const segments = collectSegments(gpxToGeoJSON(xml))

    if (!segments.length) {
      throw new Error('В файле не найдено ни одного трека')
    }

    stats.value = calculateStats(segments)
    await syncMapSize()
    drawTrack(segments)
  } catch (error) {
    clearTrack()
    stats.value = null
    errorMessage.value = error instanceof Error ? error.message : 'Не удалось прочитать GPX-файл'
    await syncMapSize()
  } finally {
    isLoading.value = false
  }
}

onMounted(async () => {
  // Leaflet обращается к window при импорте, поэтому грузим его только на клиенте
  const L = (await import('leaflet')).default

  if (!mapEl.value) return

  leaflet = L
  map = L.map(mapEl.value, {
    center: ELBRUS_CENTER,
    zoom: DEFAULT_ZOOM,
    zoomControl: true
  })

  L.tileLayer(OSM_URL, {
    maxZoom: 19,
    attribution: OSM_ATTRIBUTION
  }).addTo(map)
})

onBeforeUnmount(() => {
  clearTrack()

  if (map) {
    map.remove()
    map = null
    leaflet = null
  }
})
</script>

<template>
  <div class="track-map">
    <div class="track-map__toolbar">
      <button type="button" class="track-map__button" :disabled="isLoading" @click="openFileDialog">
        {{ isLoading ? 'Читаем файл…' : 'Выбрать GPX-файл' }}
      </button>
      <input
        ref="fileInputEl"
        class="track-map__input"
        type="file"
        accept=".gpx,application/gpx+xml"
        @change="onFileChange"
      >
    </div>

    <div ref="mapEl" class="track-map__canvas" />

    <p v-if="errorMessage" class="track-map__error" role="alert">{{ errorMessage }}</p>

    <dl v-if="stats" class="track-map__stats">
      <div class="track-map__stat">
        <dt>Длина трека</dt>
        <dd>{{ distanceLabel }}</dd>
      </div>
      <div class="track-map__stat">
        <dt>Набор высоты</dt>
        <dd>{{ ascentLabel }}</dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.track-map {
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-height: 320px;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.track-map__toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.track-map__button {
  padding: 8px 16px;
  border: none;
  border-radius: 8px;
  background: #2b6cb0;
  color: #fff;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.track-map__button:hover:not(:disabled) {
  background: #2c5282;
}

.track-map__button:disabled {
  cursor: progress;
  opacity: 0.7;
}

.track-map__input {
  display: none;
}

.track-map__canvas {
  flex: 1 1 auto;
  min-height: 240px;
  border-radius: 12px;
  overflow: hidden;
}

.track-map__error {
  margin: 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: #fff5f5;
  color: #c53030;
  font-size: 14px;
}

.track-map__stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 24px;
  margin: 0;
  padding: 10px 14px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #f8fafc;
}

.track-map__stat {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 0;
}

.track-map__stat dt {
  color: #64748b;
  font-size: 13px;
}

.track-map__stat dd {
  margin: 0;
  color: #1e293b;
  font-size: 16px;
  font-weight: 600;
}

@media (max-width: 600px) {
  .track-map__stats {
    gap: 4px 16px;
    padding: 8px 10px;
  }

  .track-map__stat dd {
    font-size: 15px;
  }
}
</style>
