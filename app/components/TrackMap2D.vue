<script setup>
// Двухмерная карта публичной страницы трека: линия трека и фото-маркеры, как на /map.
// Маркеры и попап снимка общие с большой картой (utils/mapPhotoMarkers.js и
// assets/css/map-photos.css), свитчер «Фото» — тот же (components/PhotoVisibilitySwitch.vue).
// Библиотека грузится динамически в onMounted, поэтому компонент работает только
// на клиенте под <ClientOnly>
import 'leaflet/dist/leaflet.css'
import { mapTrackLineStyles } from '#shared/utils/mapTrackStyle'
import { summitLatLngPoints } from '#shared/utils/summits'
import {
  photoMarkerIcon as buildPhotoMarkerIcon,
  photoPopupContent as buildPhotoPopupContent
} from '~/utils/mapPhotoMarkers'

const props = defineProps({
  // Сегменты трека: [lon, lat, ele]
  segments: { type: Array, default: () => [] },
  name: { type: String, default: '' },
  // Фото трека: маркеры с превью на карте, по клику на превью — лайтбокс
  photos: { type: Array, default: () => [] },
  // Вершины рядом с треком: коралловые точки с постоянной подписью названия
  summits: { type: Array, default: () => [] }
})

const emit = defineEmits(['open-3d'])

const mapEl = ref(null)
const state = ref('loading')
const errorMessage = ref('')
// Снимок, открытый на весь экран: лайтбокс тот же, что у коллажа фото
const activePhoto = ref(null)

// Показывать ли фото на карте: общий с /map выбор, запоминается в localStorage
const { photosVisible, readStoredPhotoVisibility } = useMapPhotos()
// Показывать ли вершины рядом с треком: выбор общий для всех карт
const { summitsVisible, readStoredSummitVisibility } = useMapSummits()

// Цвет и ширина линии — из настроек профиля смотрящего: тот же выбор, что на /map
const { mapStyle } = useProfile()
const trackLine = computed(() => mapTrackLineStyles(mapStyle.value).selected)

const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const CASING_COLOR = '#ffffff'
// Вершина на карте — коралловый кружок с белой обводкой, как у меток на карте
const SUMMIT_COLOR = '#ff6858'
// Белая обводка шире линии на 3 px, как у 3D-вида трека
const CASING_EXTRA_WIDTH = 3
const FIT_PADDING = [24, 24]

let map = null
let leaflet = null
let layerGroup = null
let photoLayer = null
let summitLayer = null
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

    L.polyline(latLngs, {
      color: CASING_COLOR,
      weight: trackLine.value.weight + CASING_EXTRA_WIDTH,
      opacity: 0.9
    }).addTo(layerGroup)
    L.polyline(latLngs, {
      color: trackLine.value.color,
      weight: trackLine.value.weight,
      opacity: 0.95
    }).addTo(layerGroup)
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

  // Вершины рядом с треком тоже входят в охват карты: иначе метка в стороне
  // от линии оказалась бы за краем кадра
  bounds = L.latLngBounds([...allPoints, ...summitLatLngPoints(props.summits)])
  fitTrack()
  state.value = 'ready'
}

// --- Вершины рядом с треком ------------------------------------------------
// Коралловый кружок на месте вершины и постоянная подпись с названием: она
// меньше названия трека на /map и не кликабельна (стили — map-summits.css).
// Точки лежат в своём слое: линия трека перерисовывается отдельно

function clearSummitMarkers() {
  if (!summitLayer) return

  summitLayer.remove()
  summitLayer = null
}

function renderSummitMarkers() {
  if (!map || !leaflet) return

  clearSummitMarkers()

  // Вершины скрыли свитчером — меток нет
  if (!summitsVisible.value) return

  // Линии ещё нет (или в треке нет точек) — метки ставить не к чему
  if (state.value !== 'ready') return

  const list = Array.isArray(props.summits) ? props.summits : []
  if (!list.length) return

  summitLayer = leaflet.layerGroup().addTo(map)

  for (const summit of list) {
    const lat = Number(summit?.lat)
    const lon = Number(summit?.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue

    leaflet
      .circleMarker([lat, lon], {
        radius: 5,
        color: CASING_COLOR,
        weight: 1.5,
        fillColor: SUMMIT_COLOR,
        fillOpacity: 1,
        interactive: false
      })
      .bindTooltip(String(summit?.name ?? ''), {
        permanent: true,
        interactive: false,
        direction: 'top',
        offset: [0, -8],
        className: 'summit-label'
      })
      .addTo(summitLayer)
  }
}

// --- Фото на карте ---------------------------------------------------------
// Те же круглые маркеры и стеклянный попап, что на /map: клик по снимку в
// попапе открывает лайтбокс с лентой фото трека и комментариями

function openPhoto(photo) {
  activePhoto.value = photo
}

function clearPhotoMarkers() {
  if (!photoLayer) return

  map?.closePopup()
  photoLayer.remove()
  photoLayer = null
}

function addPhotoMarker(photo) {
  if (!photoLayer || photo.lat === null || photo.lng === null) return

  const marker = leaflet.marker([photo.lat, photo.lng], {
    icon: buildPhotoMarkerIcon(leaflet, photo),
    title: photo.caption || 'Фото'
  })

  marker.bindPopup(buildPhotoPopupContent(photo, { onOpen: openPhoto }), {
    maxWidth: 260,
    closeButton: false
  })
  marker.addTo(photoLayer)
}

function renderPhotoMarkers() {
  if (!map || !leaflet) return

  clearPhotoMarkers()

  // Фото скрыли свитчером — маркеров нет
  if (!photosVisible.value) return

  photoLayer = leaflet.layerGroup().addTo(map)

  for (const photo of Array.isArray(props.photos) ? props.photos : []) addPhotoMarker(photo)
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

    // Сохранённый выбор свитчеров «Фото» и «Вершины» читаем до первой отрисовки
    // маркеров, чтобы карта открылась в том же состоянии, что и /map
    readStoredPhotoVisibility()
    readStoredSummitVisibility()
    drawTrack()
    renderSummitMarkers()
    renderPhotoMarkers()
  } catch (error) {
    state.value = 'error'
    errorMessage.value = error?.data?.message || 'Не удалось загрузить карту трека'
  }
})

// Точка под курсором профиля высоты: тот же маркер, что и на большой карте, —
// белая заливка и обводка в цвет линии трека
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
      color: trackLine.value.color,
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

// Фото догрузились или свитчер «Фото» переключили — перерисовываем маркеры
watch([() => props.photos, photosVisible], renderPhotoMarkers, { flush: 'post' })

// Свитчер «Вершины» переключили — метки снимаем или ставим заново; охват карты
// не пересчитываем, чтобы карта не прыгала при переключении
watch(summitsVisible, renderSummitMarkers, { flush: 'post' })

// Вершины пришли или изменились — обновляем метки и охват карты
watch(
  () => props.summits,
  () => {
    if (!map) return

    drawTrack()
    renderSummitMarkers()
  },
  { flush: 'post' }
)

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  map?.remove()
  map = null
  leaflet = null
  layerGroup = null
  photoLayer = null
  summitLayer = null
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
    <!-- Управление поверх карты, как на /map: переключатель 3D-вида, свитчеры
         «Фото» и «Вершины» -->
    <div v-if="state === 'ready'" class="track-map2d__controls">
      <button
        type="button"
        class="track-map2d__control"
        title="Открыть 3D-вид трека"
        @click="emit('open-3d')"
      >
        3D
      </button>
      <PhotoVisibilitySwitch />
      <SummitVisibilitySwitch />
    </div>
    <p v-if="state === 'loading'" class="track-map2d__hint">Загружаем карту…</p>
    <p v-else-if="state === 'empty'" class="track-map2d__hint">В треке нет точек для карты</p>
    <p v-else-if="state === 'error'" class="track-map2d__hint track-map2d__hint--error" role="alert">
      {{ errorMessage }}
    </p>
    <PhotoLightbox
      v-if="activePhoto"
      v-model:photo="activePhoto"
      :photos="photos"
      @close="activePhoto = null"
    />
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

/* Кнопки поверх карты: тот же вид «таблеток», что у свитчера «Фото» на /map.
   Слой выше маркеров, но ниже попапов — карточка снимка важнее управления */
.track-map2d__controls {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 650;
  display: flex;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}

.track-map2d__controls > * {
  pointer-events: auto;
}

.track-map2d__control {
  padding: 7px 13px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  font-family: var(--f);
  font-size: 13px;
  font-weight: 600;
  /* Высота строки равна высоте дорожки свитчера: обе «таблетки» одной высоты */
  line-height: 20px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.track-map2d__control:hover {
  background: var(--surface-soft);
}

.track-map2d__control:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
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
