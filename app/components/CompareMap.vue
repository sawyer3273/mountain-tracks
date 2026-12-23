<script setup>
// Общая карта двух треков: линии A и B на одном Leaflet-слое, обе линии
// вписываются в видимую область. Leaflet подключается только на клиенте
// (компонент стоит под <ClientOnly>), как в TrackMap2D.vue; карта, наблюдатель
// размера и маркер освобождаются в onBeforeUnmount.
const props = defineProps({
  // [{ side: 'a'|'b', name, color, segments: [[[lon, lat, ele], …], …] }]
  tracks: { type: Array, default: () => [] }
})

const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

const mapEl = ref(null)
const state = ref('loading')
const errorMessage = ref('')

let map = null
let leaflet = null
let resizeObserver = null
let pointMarker = null
let bounds = null
let layers = []
let currentTracks = []

// Сегменты трека в линии Leaflet: [lon, lat, ele] -> [lat, lon]
function toLines(track) {
  const segments = Array.isArray(track?.segments) ? track.segments : []

  return segments
    .map((segment) =>
      (Array.isArray(segment) ? segment : [])
        .filter(
          (point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
        )
        .map((point) => [point[1], point[0]])
    )
    .filter((line) => line.length > 1)
}

function clearLayers() {
  for (const layer of layers) layer.remove()

  layers = []
  bounds = null
}

function drawTracks() {
  if (!map || !leaflet) return

  clearLayers()
  bounds = leaflet.latLngBounds([])

  for (const track of currentTracks) {
    const lines = toLines(track)
    const label = track.name || 'Трек'

    for (const line of lines) {
      for (const latLng of line) bounds.extend(latLng)

      // Белая подложка: цветные линии не сливаются на пёстрой карте
      layers.push(
        leaflet
          .polyline(line, { color: '#ffffff', weight: 7, opacity: 0.85, interactive: false })
          .addTo(map)
      )
      layers.push(
        leaflet
          .polyline(line, { color: track.color, weight: 4, opacity: 0.95 })
          .bindTooltip(label)
          .addTo(map)
      )
    }

    const line = lines[0]
    if (line?.length) {
      const first = line[0]
      const last = line[line.length - 1]
      const side = String(track.side || '').toUpperCase()

      layers.push(
        leaflet
          .circleMarker(first, {
            radius: 6,
            color: '#ffffff',
            weight: 2,
            fillColor: track.color,
            fillOpacity: 1
          })
          .bindTooltip(`Старт ${side}`)
          .addTo(map)
      )
      layers.push(
        leaflet
          .circleMarker(last, {
            radius: 6,
            color: track.color,
            weight: 2,
            fillColor: '#ffffff',
            fillOpacity: 1
          })
          .bindTooltip(`Финиш ${side}`)
          .addTo(map)
      )
    }
  }

  if (bounds.isValid()) {
    map.fitBounds(bounds, { padding: [28, 28] })
    state.value = 'ready'
  } else {
    state.value = 'empty'
  }
}

// Точка под курсором профиля: маркер цвета своего трека
function showPoint(side, point) {
  if (!map || !leaflet) return

  const lat = Number(point?.lat)
  const lon = Number(point?.lon ?? point?.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    clearPoint()

    return
  }

  const track = currentTracks.find((item) => item.side === side)
  const color = track?.color || '#14243a'

  if (pointMarker) {
    pointMarker.setLatLng([lat, lon])
    pointMarker.setStyle({ color })

    return
  }

  pointMarker = leaflet
    .circleMarker([lat, lon], {
      radius: 7,
      color,
      weight: 3,
      fillColor: '#ffffff',
      fillOpacity: 1,
      interactive: false
    })
    .addTo(map)
}

function clearPoint() {
  if (!pointMarker) return

  pointMarker.remove()
  pointMarker = null
}

defineExpose({ showPoint, clearPoint })

onMounted(async () => {
  try {
    currentTracks = Array.isArray(props.tracks) ? props.tracks : []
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

    drawTracks()
  } catch (error) {
    state.value = 'error'
    errorMessage.value = error?.data?.message || 'Не удалось загрузить карту'
  }
})

watch(
  () => props.tracks,
  (value) => {
    currentTracks = Array.isArray(value) ? value : []
    if (map) drawTracks()
  }
)

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  clearLayers()
  map?.remove()
  map = null
  leaflet = null
  pointMarker = null
  bounds = null
  currentTracks = []
})
</script>

<template>
  <div class="compare-map">
    <div
      ref="mapEl"
      class="compare-map__canvas"
      role="img"
      aria-label="Карта двух сравниваемых треков"
    />
    <p v-if="state === 'loading'" class="compare-map__hint">Загружаем карту…</p>
    <p v-else-if="state === 'empty'" class="compare-map__hint">В треках нет точек для карты</p>
    <p v-else-if="state === 'error'" class="compare-map__hint compare-map__hint--error" role="alert">
      {{ errorMessage }}
    </p>
  </div>
</template>

<style scoped>
.compare-map {
  position: relative;
  height: 420px;
  overflow: hidden;
  border: 1px solid var(--tm-border);
  border-radius: 16px;
  background: color-mix(in srgb, var(--tm-forest) 4%, var(--tm-card));
}

.compare-map__canvas {
  width: 100%;
  height: 100%;
}

.compare-map__hint {
  position: absolute;
  top: 50%;
  left: 50%;
  margin: 0;
  transform: translate(-50%, -50%);
  color: var(--tm-ink-muted);
  font-size: 14px;
  text-align: center;
}

.compare-map__hint--error {
  color: var(--danger);
  font-weight: 700;
}

@media (max-width: 700px) {
  .compare-map {
    height: 300px;
  }
}
</style>

