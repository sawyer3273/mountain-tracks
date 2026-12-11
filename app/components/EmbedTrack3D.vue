<script setup>
// 3D-карта встроенного трека: то же, что 3D-вид в приложении (components/Track3D.vue),
// но без окна, без списков и без полноэкранных фото — только карта, кнопка облёта
// и маркеры снимков. Стиль карты, рельеф, облёт и курсор берутся из общих модулей
// (app/utils/map3d.js, app/composables/use*), MapLibre грузится динамически.
import {
  FIT_PADDING,
  FLIGHT_PITCH,
  START_PITCH,
  TERRAIN_EXAGGERATION,
  addFlightCursorImage,
  elevationTilesUrl,
  map3dStyle,
  trackBearing,
  trackBounds
} from '~/utils/map3d'

const props = defineProps({
  // Ответ /api/embed/track: настройки, метаданные трека, линия, фото
  data: { type: Object, required: true },
  // Подписи интерфейса на языке виджета (передаёт страница /embed/track/[id])
  texts: { type: Object, default: () => ({}) }
})

// Карта загрузилась: страница по этому событию отмечает показ виджета
const emit = defineEmits(['ready'])

const config = useRuntimeConfig()

const ELEVATION_URL = elevationTilesUrl(config.public.elevationTilesUrl)
const TRACK_COLOR = '#ff4d00'
const TRACK_WIDTH = 4
const CASING_COLOR = '#ffffff'
const CASING_WIDTH = 7
const START_COLOR = '#2f9e44'
const FINISH_COLOR = '#e03131'

const containerEl = ref(null)
const isLoading = ref(true)
const loadError = ref('')
const isReady = ref(false)

const options = computed(() => props.data.options ?? {})
const isDark = computed(() => options.value.theme === 'dark')

// Линии трека без высоты: MapLibre сам кладёт их на рельеф
const lines = computed(() =>
  (props.data.coords ?? [])
    .filter((line) => Array.isArray(line) && line.length > 1)
    .map((line) => line.map(([lon, lat]) => [lon, lat]))
)

const points = computed(() => lines.value.flat())
const hasTrack = computed(() => points.value.length > 1)

// Фото на карте: только те, у которых есть координаты
const placedPhotos = computed(() =>
  (props.data.photos ?? []).filter((photo) => photo.lat !== null && photo.lng !== null)
)

const trackGeoJson = computed(() => ({
  type: 'FeatureCollection',
  features: lines.value.map((line) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: line }
  }))
}))

const pointsGeoJson = computed(() => {
  const track = points.value
  const features = []

  if (track.length) {
    features.push({
      type: 'Feature',
      properties: { kind: 'start' },
      geometry: { type: 'Point', coordinates: track[0] }
    })
    features.push({
      type: 'Feature',
      properties: { kind: 'finish' },
      geometry: { type: 'Point', coordinates: track[track.length - 1] }
    })
  }

  return { type: 'FeatureCollection', features }
})

// Рельеф: если плитки высот не пришли, карта остаётся плоской, но рабочей
const { reliefError, startTimer: startReliefTimer, attach: attachRelief } = useMap3dRelief({
  elevationUrl: ELEVATION_URL,
  onFail: onReliefFail
})

const {
  isFlying,
  stop: stopFlight,
  toggle: toggleFlight
} = useTrack3dFlight({
  getMap: () => map,
  getPoints: () => points.value,
  getPitch: () => (reliefError.value ? 0 : FLIGHT_PITCH)
})

let maplibregl = null
let map = null
let detachRelief = null
let isUnmounted = false
let viewPrepared = false
let autoplayStarted = false
let photoPopup = null
const photoMarkers = new Map()

// Подпись кнопки облёта: из настроек виджета, с запасным вариантом на языке страницы
const flightLabel = computed(() => props.texts.flight || 'Облёт трека')

function mapStyle() {
  const style = map3dStyle({
    elevationUrl: ELEVATION_URL,
    withFlightCursor: true,
    sources: {
      track: { type: 'geojson', data: trackGeoJson.value },
      'track-points': { type: 'geojson', data: pointsGeoJson.value }
    },
    layers: [
      // Белая обводка под линией держит трек видимым на пестром рельефе
      {
        id: 'track-casing',
        type: 'line',
        source: 'track',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': CASING_COLOR, 'line-width': CASING_WIDTH, 'line-opacity': 0.9 }
      },
      {
        id: 'track-line',
        type: 'line',
        source: 'track',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': TRACK_COLOR, 'line-width': TRACK_WIDTH }
      },
      {
        id: 'track-start',
        type: 'circle',
        source: 'track-points',
        filter: ['==', ['get', 'kind'], 'start'],
        paint: {
          'circle-radius': 7,
          'circle-color': START_COLOR,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 3
        }
      },
      {
        id: 'track-finish',
        type: 'circle',
        source: 'track-points',
        filter: ['==', ['get', 'kind'], 'finish'],
        paint: {
          'circle-radius': 7,
          'circle-color': FINISH_COLOR,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 3
        }
      }
    ]
  })

  // Рельеф отключён в настройках виджета: убираем высоты, тени и небо
  if (!options.value.terrain) {
    delete style.terrain
    delete style.sky
    style.layers = style.layers.filter((layer) => layer.id !== 'hillshade')
  }

  return style
}

// Камера над треком: pitch 0 — плоский вид сверху (когда рельефа нет)
function fitToTrack(duration = 0, pitch = START_PITCH) {
  if (!map) return

  const track = points.value

  if (!track.length) return

  map.fitBounds(trackBounds(track), {
    padding: FIT_PADDING,
    pitch,
    bearing: pitch ? trackBearing(track) : 0,
    duration
  })
}

// Рельеф не пришёл: карта остаётся рабочей, но плоской
function onReliefFail() {
  stopFlight()
  prepareView()

  if (!map) return

  try {
    if (map.getLayer('hillshade')) map.removeLayer('hillshade')

    map.setTerrain(null)
    fitToTrack(400, 0)
  } catch {
    // Стиль ещё не загрузился — рельефа в нём и не будет
  }
}

// Стиль загружен: показываем кнопки, маркеры и, если просили, запускаем облёт.
// Ждать все плитки рельефа нельзя — на медленной сети виджет так и висел бы
// с надписью «Загружаем…»
function prepareView() {
  if (viewPrepared || !map) return

  viewPrepared = true
  isReady.value = true
  isLoading.value = false
  // Показ виджета отмечает страница — ровно один раз за открытие окна
  emit('ready')
  // Иконка курсора нужна до первого облёта: добавить её можно только по загруженному стилю
  addFlightCursorImage(map)
  createPhotoMarkers()
  startReliefTimer()

  if (options.value.autoplay && !autoplayStarted) {
    autoplayStarted = true
    toggleFlight()
  }
}

// Сброс вида: обратно к начальному наклону и курсу вдоль трека
function resetView() {
  stopFlight()
  fitToTrack(700, reliefError.value || !options.value.terrain ? 0 : START_PITCH)
}

// Превью снимка: уменьшенная копия и подпись, без листания — в виджете
// достаточно посмотреть одно фото
function photoPopupContent(photo) {
  const root = document.createElement('div')

  root.className = 'embed-track__popup'

  const image = document.createElement('img')

  image.className = 'embed-track__popup-image'
  image.src = photo.mediumUrl || photo.thumbUrl
  image.alt = photo.caption ? `${props.texts.photo || 'Фото'}: ${photo.caption}` : props.texts.photo || 'Фото'
  image.loading = 'lazy'
  root.append(image)

  if (photo.caption) {
    const caption = document.createElement('p')

    caption.className = 'embed-track__popup-caption'
    caption.textContent = photo.caption
    root.append(caption)
  }

  return root
}

function openPhotoPopup(photo) {
  if (!map || !maplibregl) return

  photoPopup?.remove()
  photoPopup = new maplibregl.Popup({ closeButton: true, offset: 22, maxWidth: '240px' })
    .setLngLat([photo.lng, photo.lat])
    .setDOMContent(photoPopupContent(photo))
    .addTo(map)
}

function destroyPhotoMarkers() {
  for (const marker of photoMarkers.values()) marker.remove()

  photoMarkers.clear()
  photoPopup?.remove()
  photoPopup = null
}

// Маркеры фото над рельефом: круглая миниатюра, клик открывает превью
function createPhotoMarkers() {
  if (!map || !maplibregl) return

  destroyPhotoMarkers()

  for (const photo of placedPhotos.value) {
    const element = document.createElement('button')

    element.type = 'button'
    element.className = 'embed-track__photo'
    element.title = photo.caption || props.texts.photo || 'Фото'
    element.setAttribute('aria-label', element.title)

    const image = document.createElement('img')

    image.src = photo.thumbUrl
    image.alt = ''
    image.loading = 'lazy'
    element.append(image)

    element.addEventListener('click', (event) => {
      event.stopPropagation()
      openPhotoPopup(photo)
    })

    photoMarkers.set(
      photo.id,
      new maplibregl.Marker({ element, anchor: 'bottom' }).setLngLat([photo.lng, photo.lat]).addTo(map)
    )
  }
}

function createMap() {
  const track = points.value
  const pitch = options.value.terrain ? START_PITCH : 0

  map = new maplibregl.Map({
    container: containerEl.value,
    style: mapStyle(),
    // Карта создаётся уже подогнанной под трек: отдельный прыжок из начального
    // вида отменял бы уже запрошенные плитки высот
    ...(track.length > 1
      ? {
          bounds: trackBounds(track),
          fitBoundsOptions: {
            padding: FIT_PADDING,
            pitch,
            bearing: pitch ? trackBearing(track) : 0,
            duration: 0
          }
        }
      : { center: track[0] ?? [0, 0], zoom: 12, pitch }),
    maxPitch: 85,
    attributionControl: false
  })

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')

  if (options.value.terrain) {
    map.addControl(
      new maplibregl.TerrainControl({ source: 'elevation', exaggeration: TERRAIN_EXAGGERATION }),
      'top-right'
    )
  }

  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right')

  map.on('style.load', prepareView)
  map.on('load', prepareView)

  detachRelief = attachRelief(map)

  // Пользователь сам взялся за камеру — облёт больше не нужен
  map.on('dragstart', stopFlight)
  map.on('wheel', stopFlight)
  map.on('dblclick', stopFlight)
}

onMounted(async () => {
  if (!hasTrack.value) {
    isLoading.value = false
    loadError.value = props.texts.noTrack || 'В треке нет точек для 3D-вида'

    return
  }

  try {
    // maplibre-gl и его CSS — только на клиенте и только когда виджет открыт
    maplibregl = await loadMapLibre()
  } catch {
    isLoading.value = false
    loadError.value = props.texts.mapError || 'Не удалось загрузить 3D-карту'

    return
  }

  if (isUnmounted) return

  try {
    createMap()
  } catch {
    isLoading.value = false
    loadError.value = props.texts.mapError || 'Не удалось загрузить 3D-карту'
  }
})

onBeforeUnmount(() => {
  isUnmounted = true
  stopFlight()
  destroyPhotoMarkers()
  detachRelief?.()
  detachRelief = null

  if (map) {
    map.remove()
    map = null
  }
})
</script>

<template>
  <div
    class="embed-track"
    :class="{ 'embed-track--dark': isDark }"
    :style="{ '--embed-accent': options.accent }"
  >
    <div ref="containerEl" class="embed-track__canvas" />

    <!-- Название и цифры трека: небольшая плашка, чтобы зритель понимал,
         какой маршрут он смотрит -->
    <div v-if="isReady" class="embed-track__info">
      <p class="embed-track__name">{{ data.track.name }}</p>
      <p class="embed-track__stats">
        {{ Math.round(data.track.distanceKm) }} {{ texts.km || 'км' }}
        · {{ Math.round(data.track.ascentM) }} {{ texts.ascent || 'м набора' }}
      </p>
    </div>

    <!-- Кнопки: облёт и сброс вида. Отдельная кнопка «фото» не нужна —
         снимки открываются маркерами на карте -->
    <div v-if="isReady" class="embed-track__tools">
      <button
        type="button"
        class="embed-track__button"
        :class="[
          `embed-track__button--${options.buttonStyle || 'accent'}`,
          { 'embed-track__button--active': isFlying }
        ]"
        :aria-pressed="isFlying"
        @click="toggleFlight()"
      >
        {{ isFlying ? texts.stop || 'Остановить' : flightLabel }}
      </button>
      <button
        type="button"
        class="embed-track__button embed-track__button--icon"
        :title="texts.reset || 'Сбросить вид'"
        :aria-label="texts.reset || 'Сбросить вид'"
        @click="resetView"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>

    <p v-if="isLoading" class="embed-track__message">{{ texts.loading || 'Загружаем 3D-карту…' }}</p>
    <p v-if="loadError" class="embed-track__message embed-track__message--error" role="alert">
      {{ loadError }}
    </p>
  </div>
</template>


<style scoped>
/* Карта занимает весь iframe: widget.js открывает её на всё окно клиента,
   поэтому размеры — 100% на 100%. Всё оформление поверх карты, ничего не
   сдвигает её */
.embed-track {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #e8eef4;
  /* Цвет кнопки приходит из настроек виджета — переменной, а не классом */
  --embed-accent: #ff6b35;
}

.embed-track__canvas {
  position: absolute;
  inset: 0;
}

/* Плашка с названием: не мешает камере — клики по ней не перехватываются */
.embed-track__info {
  position: absolute;
  top: 10px;
  left: 10px;
  max-width: calc(100% - 96px);
  padding: 7px 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.18);
  pointer-events: none;
}

.embed-track__name {
  margin: 0;
  overflow: hidden;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.25;
  color: #0f172a;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.embed-track__stats {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 1.2;
  color: #475569;
}

.embed-track__tools {
  position: absolute;
  bottom: 12px;
  left: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-width: calc(100% - 20px);
}

/* Кнопка облёта: размер под палец на телефоне, контраст — под карту */
.embed-track__button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 38px;
  padding: 8px 14px;
  border: 0;
  border-radius: 10px;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 3px 12px rgba(15, 23, 42, 0.28);
  transition: transform 0.12s ease, background 0.12s ease;
}

.embed-track__button:hover {
  transform: translateY(-1px);
}

.embed-track__button:focus-visible {
  outline: 3px solid rgba(28, 126, 214, 0.65);
  outline-offset: 2px;
}

.embed-track__button--accent {
  background: var(--embed-accent);
  color: #ffffff;
}

.embed-track__button--light {
  background: #ffffff;
  color: #0f172a;
}

.embed-track__button--dark {
  background: #0f172a;
  color: #ffffff;
}

/* Облёт идёт: кнопка гаснет, чтобы было видно, что нажатие остановит полёт */
.embed-track__button--active {
  opacity: 0.75;
}

.embed-track__button--icon {
  min-width: 38px;
  padding: 8px;
  background: rgba(255, 255, 255, 0.94);
  color: #0f172a;
}

.embed-track__button--icon svg {
  width: 18px;
  height: 18px;
}

/* Маркер фото: круглая миниатюра с белым ободком */
.embed-track__photo {
  width: 38px;
  height: 38px;
  padding: 0;
  overflow: hidden;
  border: 2px solid #ffffff;
  border-radius: 50%;
  background: #e2e8f0;
  box-shadow: 0 3px 10px rgba(15, 23, 42, 0.35);
  cursor: pointer;
}

.embed-track__photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.embed-track__photo:hover {
  border-color: var(--embed-accent);
}

.embed-track__popup-image {
  display: block;
  width: 220px;
  height: auto;
  border-radius: 8px;
}

.embed-track__popup-caption {
  max-width: 220px;
  margin: 6px 0 0;
  font-size: 12px;
  line-height: 1.3;
  color: #0f172a;
}

/* Сообщения о загрузке и ошибке: по центру, с той же плашкой, что у названия */
.embed-track__message {
  position: absolute;
  top: 50%;
  left: 50%;
  margin: 0;
  padding: 10px 14px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.18);
  font-size: 13px;
  color: #334155;
  text-align: center;
  transform: translate(-50%, -50%);
}

.embed-track__message--error {
  max-width: min(360px, 86%);
  color: #b42318;
}

/* Тёмная тема: подложка карты остаётся OSM, меняются панели и кнопки —
   так снимки и цвета рельефа остаются естественными */
.embed-track--dark .embed-track__info,
.embed-track--dark .embed-track__message,
.embed-track--dark .embed-track__button--icon {
  background: rgba(15, 23, 42, 0.92);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
}

.embed-track--dark .embed-track__name,
.embed-track--dark .embed-track__button--icon {
  color: #f1f5f9;
}

.embed-track--dark .embed-track__stats {
  color: #94a3b8;
}

.embed-track--dark .embed-track__message {
  color: #e2e8f0;
}

.embed-track--dark .embed-track__message--error {
  color: #fca5a5;
}
</style>

