<script setup>
// 3D-вид трека на MapLibre GL: рельеф из raster-dem, тени, небо и облёт по линии.
// Стиль карты, источник высот, рельеф, курсор и облёт лежат в общих модулях
// (app/utils/map3d.js и app/composables/use*.js): тот же код использует режим
// «все треки в 3D», поэтому здесь остаётся только своё — линии трека и окно.
// MapLibre грузится динамически в onMounted: в серверный бандл и в основную
// Leaflet-карту он не попадает, окно создаётся только на клиенте.
import { mapTrackLineStyles } from '#shared/utils/mapTrackStyle'
import { summitLonLatPoints } from '#shared/utils/summits'
import {
  COMMENT_POINT_SNAP_M,
  COMMENT_TARGET_POINT,
  commentPointKey,
  nearestCommentPoint,
  nearestTrackPoint
} from '#shared/utils/comments'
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
import { photoNeighbours, photoSequence } from '~/utils/photoSequence'

const props = defineProps({
  // id трека — для комментариев к точкам на линии
  trackId: { type: String, default: '' },
  // Точки трека по сегментам: [lon, lat, ele]
  segments: { type: Array, default: () => [] },
  // Название трека — в заголовке окна
  name: { type: String, default: '' },
  // Фото трека: маркеры над рельефом, по клику — превью, а по клику на снимке —
  // он же на весь экран
  photos: { type: Array, default: () => [] },
  // Вершины рядом с треком: коралловые точки с постоянными подписями названий
  summits: { type: Array, default: () => [] }
})

const emit = defineEmits(['close'])

const config = useRuntimeConfig()

// Адрес плиток высот — из runtimeConfig (по умолчанию Terrarium)
const ELEVATION_URL = elevationTilesUrl(config.public.elevationTilesUrl)
// Трек: яркая линия с белой обводкой снизу — читается на любом рельефе.
// Цвет и ширина линии — из настроек профиля смотрящего
const { mapStyle: profileMapStyle } = useProfile()
const trackLine = computed(() => mapTrackLineStyles(profileMapStyle.value).selected)
const CASING_COLOR = '#ffffff'
// Белая обводка шире линии на 3 px
const CASING_EXTRA_WIDTH = 3
const START_COLOR = '#2f9e44'
const FINISH_COLOR = '#e03131'

const containerEl = ref(null)
const closeButtonEl = ref(null)
// Карта ещё создаётся: показываем подсказку вместо пустого прямоугольника
const isLoading = ref(true)
// 3D-карту вообще не удалось поднять (нет модуля, нечего рисовать)
const loadError = ref('')
const isReady = ref(false)

// Рельеф не загрузился: остаёмся на обычной карте без 3D и теней
const {
  reliefError,
  startTimer: startReliefTimer,
  attach: attachRelief
} = useMap3dRelief({ elevationUrl: ELEVATION_URL, onFail: onReliefFail })

// Облёт по линии трека: камера, курс и курсор-шарик — общий композабл
const {
  isFlying,
  stop: stopFlight,
  toggle: toggleFlight
} = useTrack3dFlight({
  getMap: () => map,
  getPoints: () => trackPoints.value,
  getPitch: () => (reliefError.value ? 0 : FLIGHT_PITCH)
})

const dialogLabel = computed(() => (props.name ? `3D-вид трека ${props.name}` : '3D-вид трека'))

// Линии трека без высоты: MapLibre сам кладёт их на рельеф
const trackLines = computed(() =>
  props.segments
    .filter((segment) => Array.isArray(segment) && segment.length > 1)
    .map((segment) => segment.map(([lon, lat]) => [lon, lat]))
)

const trackPoints = computed(() => trackLines.value.flat())

// Охват камерой: линия трека и вершины рядом. Вершина стоит в стороне от линии,
// и без неё подпись вершины осталась бы за краем кадра
const boundsPoints = computed(() => [
  ...trackPoints.value,
  ...summitLonLatPoints(props.summits)
])

const hasTrack = computed(() => trackPoints.value.length > 1)

const trackGeoJson = computed(() => ({
  type: 'FeatureCollection',
  features: trackLines.value.map((line) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: line }
  }))
}))

// Старт и финиш — отдельный источник: кружки включаем фильтром по kind
const pointsGeoJson = computed(() => {
  const points = trackPoints.value
  const features = []

  if (points.length) {
    features.push({
      type: 'Feature',
      properties: { kind: 'start' },
      geometry: { type: 'Point', coordinates: points[0] }
    })
    features.push({
      type: 'Feature',
      properties: { kind: 'finish' },
      geometry: { type: 'Point', coordinates: points[points.length - 1] }
    })
  }

  return { type: 'FeatureCollection', features }
})

let maplibregl = null
let map = null
// Отписка от событий рельефа: таймер ожидания плиток высот снимается вместе с ней
let detachRelief = null
let isUnmounted = false
let previousOverflow = ''
// Маркеры фото: id → marker. Превью в попапе, по клику — снимок на весь экран
const photoMarkers = new Map()
let photoPopup = null
// Приближение карты, когда переходим к соседнему снимку стрелкой в превью
const PHOTO_ZOOM = 14

// Фото трека, которые видно на карте: у остальных нет координат
const placedPhotos = computed(() =>
  props.photos.filter((photo) => photo.lat !== null && photo.lng !== null)
)

// Свитчер «Фото» общий с картой: скрытые снимки не показываем и в 3D-виде
const { photosVisible, readStoredPhotoVisibility } = useMapPhotos()
// Свитчер «Вершины» тоже общий: выключенные метки в 3D-виде не ставятся
const { summitsVisible, readStoredSummitVisibility } = useMapSummits()

// Снимок, открытый на весь экран: null — модалка закрыта
const lightboxPhoto = ref(null)
// Крестик модалки: на него же переводим фокус при открытии
const lightboxCloseEl = ref(null)

// Модалка листает ту же ленту, что и стрелки в превью: снимки одного трека.
// position/total — счётчик «3 / 12». Лента закольцована: после последнего снимка
// «следующее» открывает первый и наоборот. Фото вне ленты (index -1) — без стрелок
const lightbox = computed(() => {
  const { items, index, prev, next } = photoSequence(placedPhotos.value, lightboxPhoto.value)
  const found = index >= 0

  return {
    photo: lightboxPhoto.value,
    prev,
    next,
    position: found ? index + 1 : 0,
    total: found ? items.length : 0
  }
})

// Клик по снимку в превью — фото на весь экран. Камеру не двигаем: за модалкой не видно
async function openLightbox(photo) {
  lightboxPhoto.value = photo

  // Фокус в модалку: с клавиатуры крестик и стрелки доступны сразу
  await nextTick()
  lightboxCloseEl.value?.focus()
}

function closeLightbox() {
  lightboxPhoto.value = null
}

// Стрелка в модалке: только листание, превью на карте остаётся прежним
function stepLightbox(direction) {
  const photo = direction > 0 ? lightbox.value.next : lightbox.value.prev

  if (photo) lightboxPhoto.value = photo
}

// Шеврон стрелки рисуем линией: текстовый символ в системных шрифтах мелкий
function photoNavIcon(direction) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')

  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', '16')
  svg.setAttribute('height', '16')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')

  path.setAttribute('d', direction === 'next' ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7')
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', 'currentColor')
  path.setAttribute('stroke-width', '3')
  path.setAttribute('stroke-linecap', 'round')
  path.setAttribute('stroke-linejoin', 'round')
  svg.append(path)

  return svg
}

// Стрелка превью: соседний снимок по ходу трека. Полупрозрачная — кадр не закрывает
function photoNavButton(direction, photo) {
  const button = document.createElement('button')

  button.type = 'button'
  button.className = `track-3d__photo-popup-nav track-3d__photo-popup-nav--${direction}`
  button.title = direction === 'next' ? 'Следующее фото' : 'Предыдущее фото'
  button.setAttribute('aria-label', button.title)
  button.append(photoNavIcon(direction))
  button.addEventListener('click', (event) => {
    // Клик по стрелке — не клик по карте: превью не должно закрыться
    event.stopPropagation()
    goToPhoto(photo)
  })

  return button
}

// Переход по стрелке: открываем превью соседнего снимка и подводим к нему карту
function goToPhoto(photo) {
  if (!map) return

  // Облёт сам ведёт камеру — стрелка его останавливает, как перетаскивание карты
  stopFlight()
  openPhotoPopup(photo)
  map.easeTo({
    center: [photo.lng, photo.lat],
    zoom: Math.max(map.getZoom(), PHOTO_ZOOM),
    duration: 600
  })
}

function openPhotoPopup(photo) {
  closeLineCommentPopup()
  photoPopup?.remove()
  // Кнопка закрытия в превью фото не нужна: карта закрывает его кликом.
  // className — карточка превью: у неё свой стеклянный ободок и padding 5px
  photoPopup = new maplibregl.Popup({
    closeButton: false,
    className: 'track-3d__photo-popup-card',
    offset: 24,
    maxWidth: '260px'
  })
    .setLngLat([photo.lng, photo.lat])
    .setDOMContent(photoPopupContent(photo))
    .addTo(map)
}

// Попап фото: превью со стрелками. Подпись — только текстом; клик по снимку
// открывает его на весь экран (ссылки «Открыть фото» больше нет)
function photoPopupContent(photo) {
  const root = document.createElement('div')

  root.className = 'track-3d__photo-popup'

  // Кадр со стрелками листания по бокам
  const figure = document.createElement('div')

  figure.className = 'track-3d__photo-popup-figure'

  const image = document.createElement('img')

  image.className = 'track-3d__photo-popup-image'
  image.src = photo.thumbUrl
  image.alt = photo.caption ? `Фото: ${photo.caption}` : 'Фото'
  image.loading = 'lazy'
  // Снимок открывает себя на весь экран — и мышью, и с клавиатуры
  image.title = 'Открыть на весь экран'
  image.tabIndex = 0
  image.setAttribute('role', 'button')
  image.setAttribute('aria-label', 'Открыть фото на весь экран')
  image.addEventListener('click', (event) => {
    // Клик по снимку не закрывает превью: после модалки возвращаемся к нему же
    event.stopPropagation()
    openLightbox(photo)
  })
  image.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return

    event.preventDefault()
    openLightbox(photo)
  })
  figure.append(image)

  // Стрелки листают ленту по кругу: есть, пока в ленте больше одного снимка
  const { prev, next } = photoNeighbours(placedPhotos.value, photo)

  if (prev) figure.append(photoNavButton('prev', prev))
  if (next) figure.append(photoNavButton('next', next))

  root.append(figure)

  if (photo.caption) {
    const caption = document.createElement('p')

    caption.className = 'track-3d__photo-popup-caption'
    caption.textContent = photo.caption
    root.append(caption)
  }

  return root
}

function destroyPhotoMarkers() {
  for (const marker of photoMarkers.values()) marker.remove()

  photoMarkers.clear()
  photoPopup?.remove()
  photoPopup = null
}

// Маркеры фото над рельефом: клик открывает окно с превью
function createPhotoMarkers() {
  if (!map || !maplibregl) return

  destroyPhotoMarkers()

  // Фото скрыли свитчером — маркеров нет
  if (!photosVisible.value) return

  for (const photo of placedPhotos.value) {
    const element = document.createElement('button')

    element.type = 'button'
    element.className = 'track-3d__photo-marker'
    element.title = photo.caption || 'Фото'

    const image = document.createElement('img')

    image.src = photo.thumbUrl
    image.alt = photo.caption ? `Фото: ${photo.caption}` : 'Фото'
    image.loading = 'lazy'
    element.append(image)

    element.addEventListener('click', (event) => {
      event.stopPropagation()
      openPhotoPopup(photo)
    })

    const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
      .setLngLat([photo.lng, photo.lat])
      .addTo(map)

    photoMarkers.set(photo.id, marker)
  }
}

// Фото могли догрузиться или свитчер «Фото» переключили, пока окно открыто
watch([() => props.photos, photosVisible], () => {
  if (viewPrepared) createPhotoMarkers()
})

// --- Вершины рядом с треком ------------------------------------------------
// Коралловая точка на месте вершины и подпись с названием над ней: подпись
// меньше названия трека и не перехватывает клики — линия и комментарии важнее
const summitMarkers = new Map()

function destroySummitMarkers() {
  for (const marker of summitMarkers.values()) marker.remove()

  summitMarkers.clear()
}

function createSummitMarkers() {
  if (!map || !maplibregl || !viewPrepared) return

  destroySummitMarkers()

  // Вершины скрыли свитчером — меток нет
  if (!summitsVisible.value) return

  for (const summit of Array.isArray(props.summits) ? props.summits : []) {
    const lat = Number(summit?.lat)
    const lon = Number(summit?.lon)
    if (!summit?.name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue

    const element = document.createElement('div')
    element.className = 'track-3d__summit'

    const label = document.createElement('span')
    label.className = 'track-3d__summit-label'
    label.textContent = String(summit.name)

    const dot = document.createElement('span')
    dot.className = 'track-3d__summit-dot'

    element.append(label, dot)

    const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
      .setLngLat([lon, lat])
      .addTo(map)

    summitMarkers.set(summit.id || `${summit.name}|${lat}|${lon}`, marker)
  }
}

// Метки могли прийти или измениться, пока окно открыто; свитчер «Вершины»
// переключают здесь же
watch(
  [() => props.summits, summitsVisible],
  () => {
    if (viewPrepared) createSummitMarkers()
  }
)

// --- Комментарии к точкам трека ---------------------------------------------
// Сводка по треку — существующие точки с числом комментариев и привязка нового
// клика к уже обсуждаемому месту. Панель та же, что на обычной карте
const { summaryOf, loadSummary } = useTrackComments()
const commentPanel = ref(null)
const commentPanelKey = computed(() => {
  const target = commentPanel.value
  if (!target) return ''

  return `${target.trackId}:${target.targetType}:${target.pointKey ?? ''}`
})
const pointCommentPoints = computed(() =>
  props.trackId ? summaryOf(props.trackId).points ?? [] : []
)
const pointCommentMarkers = new Map()
let lineCommentPopup = null

function closeCommentPanel() {
  commentPanel.value = null
}

async function onCommentsChanged() {
  const target = commentPanel.value
  if (target?.trackId) await loadSummary(target.trackId, { force: true })
}

// Точка на линии под кликом: ближайшая точка трека, а если рядом (в пределах
// COMMENT_POINT_SNAP_M) уже есть обсуждение — присоединяемся к нему
function commentPointAt(lat, lon) {
  const nearest = props.segments?.length
    ? nearestTrackPoint(props.segments, lat, lon)
    : null
  const base = nearest ?? { lat, lon, distanceM: 0 }
  const snapped = nearestCommentPoint(
    pointCommentPoints.value,
    base.lat,
    base.lon,
    COMMENT_POINT_SNAP_M
  )

  if (snapped) {
    return {
      lat: snapped.lat,
      lon: snapped.lon,
      distanceM: snapped.distanceM,
      pointKey: snapped.pointKey,
      count: snapped.count
    }
  }

  return {
    lat: base.lat,
    lon: base.lon,
    distanceM: base.distanceM,
    pointKey: commentPointKey(base.lat, base.lon),
    count: 0
  }
}

function openPointComments(point) {
  if (!props.trackId) return

  const lat = Number(point?.lat)
  const lon = Number(point?.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return

  const rawDistance = point?.distanceM
  const distanceM =
    rawDistance === null || rawDistance === undefined ? null : Number(rawDistance)

  closeLineCommentPopup()
  photoPopup?.remove()
  photoPopup = null
  commentPanel.value = {
    trackId: props.trackId,
    targetType: COMMENT_TARGET_POINT,
    pointKey: point.pointKey || commentPointKey(lat, lon),
    lat,
    lon,
    distanceM: Number.isFinite(distanceM) ? distanceM : null
  }
  loadSummary(props.trackId)
}

function closeLineCommentPopup() {
  if (!lineCommentPopup) return

  const popup = lineCommentPopup
  lineCommentPopup = null
  popup.remove()
}

// Подсказка на линии: карточка та же стеклянная, что у превью фото
function openLineCommentPopup(point, lngLat) {
  if (!map || !maplibregl) return

  closeLineCommentPopup()
  photoPopup?.remove()
  photoPopup = null

  const root = document.createElement('div')

  root.className = 'track-3d__line-comment'

  const hint = document.createElement('p')

  hint.className = 'track-3d__line-comment-hint'
  hint.textContent = point.count > 0
    ? `Здесь уже есть обсуждение · ${point.count}`
    : 'Точка на треке'
  root.append(hint)

  const button = document.createElement('button')

  button.type = 'button'
  button.className = 'track-3d__line-comment-button'
  button.textContent = 'Комментировать это место'
  button.addEventListener('click', (event) => {
    event.stopPropagation()
    closeLineCommentPopup()
    openPointComments(point)
  })
  root.append(button)

  const popup = new maplibregl.Popup({
    closeButton: false,
    className: 'track-3d__photo-popup-card',
    offset: 8,
    maxWidth: '240px'
  })
    .setLngLat([lngLat.lng, lngLat.lat])
    .setDOMContent(root)

  popup.on('close', () => {
    if (lineCommentPopup === popup) lineCommentPopup = null
  })
  lineCommentPopup = popup
  popup.addTo(map)
}

function destroyPointCommentMarkers() {
  for (const marker of pointCommentMarkers.values()) marker.remove()

  pointCommentMarkers.clear()
}

function createPointCommentMarkers() {
  if (!map || !maplibregl || !viewPrepared) return

  destroyPointCommentMarkers()

  for (const point of pointCommentPoints.value) {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue

    const element = document.createElement('button')

    element.type = 'button'
    element.className = 'track-3d__comment-marker'
    element.textContent = String(point.count)
    element.title = `Комментарии к точке: ${point.count}`
    element.setAttribute('aria-label', `Комментарии к точке: ${point.count}`)
    element.addEventListener('click', (event) => {
      event.stopPropagation()
      openPointComments(point)
    })

    const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
      .setLngLat([point.lon, point.lat])
      .addTo(map)

    pointCommentMarkers.set(
      point.pointKey ?? `${point.lat},${point.lon}`,
      marker
    )
  }
}

// Линия под точкой экрана: небольшой запас по пикселям, чтобы в неё было проще
// попасть мышью и пальцем
function trackLineAt(point) {
  if (!map || !point) return false

  const layers = ['track-line', 'track-casing'].filter((id) => map.getLayer(id))
  if (!layers.length) return false

  const pad = 8
  const box = [
    [point.x - pad, point.y - pad],
    [point.x + pad, point.y + pad]
  ]

  return map.queryRenderedFeatures(box, { layers }).length > 0
}

function onMapClick(event) {
  if (!props.trackId || !trackLineAt(event.point)) return

  stopFlight()
  openLineCommentPopup(
    commentPointAt(event.lngLat.lat, event.lngLat.lng),
    event.lngLat
  )
}

function onMapHover(event) {
  if (!map) return

  map.getCanvas().style.cursor = trackLineAt(event.point) ? 'pointer' : ''
}

watch(
  () => props.trackId,
  (id) => {
    closeCommentPanel()
    closeLineCommentPopup()
    if (id) loadSummary(id)
  },
  { immediate: true }
)

// Сводка пришла или обновилась после нового комментария — пересобираем маркеры
watch(pointCommentPoints, () => {
  if (viewPrepared) createPointCommentMarkers()
})

// Стиль 3D-карты: общая основа (OSM, высоты, тени, небо) плюс линии трека,
// точки старта и финиша и курсор облёта
function mapStyle() {
  return map3dStyle({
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
        paint: {
          'line-color': CASING_COLOR,
          'line-width': trackLine.value.weight + CASING_EXTRA_WIDTH,
          'line-opacity': 0.9
        }
      },
      {
        id: 'track-line',
        type: 'line',
        source: 'track',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': trackLine.value.color, 'line-width': trackLine.value.weight }
      },
      {
        id: 'track-start',
        type: 'circle',
        source: 'track-points',
        filter: ['==', ['get', 'kind'], 'start'],
        paint: {
          'circle-radius': 8,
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
          'circle-radius': 8,
          'circle-color': FINISH_COLOR,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 3
        }
      }
    ]
  })
}

// Подгоняем камеру под трек; duration 0 — сразу, без анимации (первый вид)
// pitch снимаем, когда рельефа нет: в плоском виде сверху трек виден целиком
function fitToTrack(duration = 700, pitch = START_PITCH) {
  if (!map) return

  const points = trackPoints.value

  if (!points.length) return

  map.fitBounds(trackBounds(boundsPoints.value), {
    padding: FIT_PADDING,
    pitch,
    bearing: pitch ? trackBearing(points) : 0,
    duration
  })
}

// Рельеф не пришёл: сообщение + обычная карта без 3D и теней.
// Вызывается общим композаблом — он же снимает таймер ожидания плиток
function onReliefFail() {
  stopFlight()
  // Кнопки и первый вид нужны и без рельефа — окно остаётся рабочей картой
  prepareView()
  isLoading.value = false

  if (!map) return

  try {
    if (map.getLayer('hillshade')) map.removeLayer('hillshade')

    map.setTerrain(null)
    // Без рельефа наклон только мешает: показываем трек целиком сверху
    fitToTrack(400, 0)
  } catch {
    // Стиль ещё не загрузился — рельефа в нём и не будет, сообщение уже показано
  }
}

let viewPrepared = false

// Трек в кадре: карта создаётся подогнанной, но контейнер мог быть ещё не размечен
function isTrackInView() {
  const points = trackPoints.value

  if (!map || points.length < 2) return true

  const view = map.getBounds()

  if (!view) return false

  const [[west, south], [east, north]] = trackBounds(boundsPoints.value)
  // Небольшой запас: подгонка считается с округлением, лишний прыжок нам не нужен
  const pad = 0.001

  return view.getWest() <= west + pad && view.getEast() >= east - pad
    && view.getSouth() <= south + pad && view.getNorth() >= north - pad
}

// Окно готово, как только разобрался стиль: ждать загрузки всех плиток рельефа нельзя —
// на медленной сети карта так и осталась бы с надписью «Загружаем…» и мёртвыми кнопками
function prepareView() {
  if (viewPrepared || !map) return

  viewPrepared = true
  isReady.value = true
  isLoading.value = false
  // Иконка курсора нужна до первого облёта: добавить её можно только по загруженному стилю
  addFlightCursorImage(map)
  // Маркеры фото — тоже по загруженному стилю
  createPhotoMarkers()
  // Маркеры точек с комментариями — там же
  createPointCommentMarkers()
  // Вершины рядом с треком — по тому же загруженному стилю
  createSummitMarkers()
  // Подгоняем только если вид не сошёлся: лишний прыжок отменяет запрос плиток высот
  if (!isTrackInView()) fitToTrack(0)
  startReliefTimer()
}

// Сброс вида: обратно к начальному наклону и курс вдоль трека.
// Без рельефа наклон не возвращаем — иначе трек уезжает за край кадра
function resetView() {
  stopFlight()
  fitToTrack(700, reliefError.value ? 0 : START_PITCH)
}

function createMap() {
  const points = trackPoints.value

  map = new maplibregl.Map({
    container: containerEl.value,
    style: mapStyle(),
    // Карта создаётся уже подогнанной под трек: отдельный прыжок из начального вида
    // отменял бы уже запрошенные плитки высот, а отменённый запрос приходит ошибкой
    ...(points.length > 1
      ? {
          bounds: trackBounds(boundsPoints.value),
          fitBoundsOptions: {
            padding: FIT_PADDING,
            pitch: START_PITCH,
            bearing: trackBearing(points),
            duration: 0
          }
        }
      : { center: points[0] ?? [0, 0], zoom: 12, pitch: START_PITCH }),
    // До 85° камера может смотреть почти от горизонта
    maxPitch: 85,
    attributionControl: false
  })

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')
  map.addControl(
    new maplibregl.TerrainControl({ source: 'elevation', exaggeration: TERRAIN_EXAGGERATION }),
    'top-right'
  )
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right')

  map.on('style.load', prepareView)
  map.on('load', prepareView)

  // Клик по линии открывает подсказку для комментария к точке; наведение меняет курсор
  map.on('mousemove', onMapHover)
  map.on('click', onMapClick)

  // Рельеф: первый таймер ожидания плиток высот и счётчик ошибок — в общем композабле
  detachRelief = attachRelief(map)
  // Пользователь сам взялся за камеру — облёт больше не нужен. События камеры
  // (zoomstart/rotatestart) для этого не годятся: их же вызывает сам облёт
  map.on('dragstart', stopFlight)
  map.on('wheel', stopFlight)
  map.on('dblclick', stopFlight)
}

// Поле комментария внутри модалки: стрелки в нём двигают курсор, а не листают фото
function isTypingTarget(target) {
  if (!target || typeof target !== 'object') return false

  return (
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'INPUT' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  )
}

function onKeydown(event) {
  // Пока открыта модалка фото, клавиши работают на неё: Escape закрывает её,
  // а не всё 3D-окно, ←/→ листают снимки той же ленты
  if (lightboxPhoto.value) {
    if (event.key === 'Escape') {
      closeLightbox()
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      if (isTypingTarget(event.target)) return

      // Иначе стрелки прокручивают страницу под модалкой
      event.preventDefault()
      stepLightbox(event.key === 'ArrowRight' ? 1 : -1)
    }

    return
  }

  if (event.key === 'Escape') emit('close')
}

// Пока открыто 3D-окно, страница под ним не прокручивается
function lockScroll() {
  previousOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
}

function unlockScroll() {
  document.body.style.overflow = previousOverflow
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  lockScroll()
  closeButtonEl.value?.focus()
  // Сохранённый выбор свитчеров «Фото» и «Вершины» — до создания маркеров
  readStoredPhotoVisibility()
  readStoredSummitVisibility()

  if (!hasTrack.value) {
    isLoading.value = false
    loadError.value = 'В треке нет точек для 3D-вида'

    return
  }

  try {
    // maplibre-gl и его CSS — только на клиенте и только когда 3D-вид открыт.
    // Модуль общий с режимом «все треки в 3D»: второй раз он не скачивается
    maplibregl = await loadMapLibre()
  } catch {
    isLoading.value = false
    loadError.value = 'Не удалось загрузить 3D-карту'

    return
  }

  // Окно успели закрыть, пока грузился модуль
  if (isUnmounted) return

  try {
    createMap()
  } catch {
    isLoading.value = false
    loadError.value = 'Не удалось загрузить 3D-карту'
  }
})

onBeforeUnmount(() => {
  isUnmounted = true
  stopFlight()
  destroyPhotoMarkers()
  destroyPointCommentMarkers()
  destroySummitMarkers()
  closeLineCommentPopup()
  detachRelief?.()
  detachRelief = null
  window.removeEventListener('keydown', onKeydown)
  unlockScroll()

  if (map) {
    map.remove()
    map = null
  }
})
</script>

<template>
  <Teleport to="body">
    <div class="track-3d" role="dialog" aria-modal="true" :aria-label="dialogLabel">
      <div class="track-3d__bar">
        <p class="track-3d__title">{{ name || 'Трек' }} · 3D-вид</p>
        <div class="track-3d__actions">
          <button type="button" class="track-3d__button" :disabled="!isReady" @click="toggleFlight">
            {{ isFlying ? 'Стоп' : 'Пролёт' }}
          </button>
          <button type="button" class="track-3d__button" :disabled="!isReady" @click="resetView">
            Сбросить вид
          </button>
          <button
            ref="closeButtonEl"
            type="button"
            class="track-3d__button track-3d__button--close"
            aria-label="Закрыть 3D-вид"
            @click="emit('close')"
          >
            ×
          </button>
        </div>
      </div>

      <div class="track-3d__body">
        <div ref="containerEl" class="track-3d__map" />
        <p v-if="isLoading" class="track-3d__hint">Загружаем 3D-карту…</p>
        <p v-if="loadError" class="track-3d__hint track-3d__hint--error" role="alert">
          {{ loadError }}
        </p>
        <!-- Рельеф не пришёл: 3D и тени выключены, обычная карта с треком осталась -->
        <p v-if="reliefError" class="track-3d__hint track-3d__hint--error" role="alert">
          {{ reliefError }}
        </p>
      </div>
    </div>

    <!-- Снимок на весь экран: открывается кликом по фото в превью. Стрелки листают
         ту же ленту (снимки трека), что и стрелки в превью на карте. Комментарии —
         прямо в этой модалке, справа от фото; на узком экране снизу. z-index выше
         3D-окна, клавиши перехватывает onKeydown -->
    <div
      v-if="lightbox.photo"
      class="track-3d__lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Фото на весь экран"
      @click.self="closeLightbox"
    >
      <button
        ref="lightboxCloseEl"
        type="button"
        class="track-3d__lightbox-close"
        aria-label="Закрыть фото"
        @click="closeLightbox"
      >
        ×
      </button>

      <button
        v-if="lightbox.prev"
        type="button"
        class="track-3d__lightbox-nav track-3d__lightbox-nav--prev"
        aria-label="Предыдущее фото"
        @click="stepLightbox(-1)"
      >
        <svg class="track-3d__lightbox-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M15 5l-7 7 7 7"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>

      <button
        v-if="lightbox.next"
        type="button"
        class="track-3d__lightbox-nav track-3d__lightbox-nav--next"
        aria-label="Следующее фото"
        @click="stepLightbox(1)"
      >
        <svg class="track-3d__lightbox-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M9 5l7 7-7 7"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>

      <div class="track-3d__lightbox-body" @click.self="closeLightbox">
        <div class="track-3d__lightbox-stage" @click.self="closeLightbox">
          <figure class="track-3d__lightbox-figure">
            <img
              class="track-3d__lightbox-image"
              :src="lightbox.photo.photoUrl"
              :alt="lightbox.photo.caption ? `Фото: ${lightbox.photo.caption}` : 'Фото'"
            >
            <figcaption
              v-if="lightbox.photo.caption"
              class="track-3d__lightbox-caption"
            >
              {{ lightbox.photo.caption }}
            </figcaption>
          </figure>
        </div>

        <div v-if="lightbox.photo.trackId" class="track-3d__lightbox-comments-pane">
          <CommentPanel
            embedded
            :track-id="lightbox.photo.trackId"
            target-type="photo"
            :photo-id="lightbox.photo.id"
            :photo="lightbox.photo"
          />
        </div>
      </div>
    </div>

    <!-- Обсуждение точки на треке: та же панель, что открывается с карты -->
    <CommentPanel
      v-if="commentPanel"
      :key="commentPanelKey"
      :track-id="commentPanel.trackId"
      :target-type="commentPanel.targetType"
      :point-key="commentPanel.pointKey ?? ''"
      :lat="commentPanel.lat ?? null"
      :lon="commentPanel.lon ?? null"
      :distance-m="commentPanel.distanceM ?? null"
      @close="closeCommentPanel"
      @changed="onCommentsChanged"
    />
  </Teleport>
</template>

<style scoped>
/* Модальное окно поверх страницы: карта занимает всё свободное место */
.track-3d {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-sizing: border-box;
  padding: 12px;
  background: rgba(15, 23, 42, 0.88);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.track-3d__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.track-3d__title {
  margin: 0;
  overflow: hidden;
  color: #f8fafc;
  font-size: 15px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-3d__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
}

.track-3d__button {
  padding: 8px 16px;
  border: none;
  border-radius: 8px;
  background: #f8fafc;
  color: #1e293b;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.track-3d__button:hover:not(:disabled) {
  background: #e2e8f0;
}

.track-3d__button:disabled {
  cursor: progress;
  opacity: 0.6;
}

.track-3d__button:focus-visible {
  outline: 2px solid #93c5fd;
  outline-offset: 2px;
}

.track-3d__button--close {
  padding: 4px 12px 8px;
  font-size: 20px;
  line-height: 1;
}

.track-3d__body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  border-radius: 12px;
  overflow: hidden;
  background: #dbe4ee;
}

.track-3d__map {
  position: absolute;
  inset: 0;
}

/* Подсказки поверх карты: загрузка и сообщение о рельефе */
.track-3d__hint {
  position: absolute;
  top: 12px;
  left: 50%;
  z-index: 1;
  max-width: calc(100% - 96px);
  margin: 0;
  padding: 6px 14px;
  transform: translateX(-50%);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.18);
  color: #1e293b;
  font-size: 13px;
  text-align: center;
}

.track-3d__hint--error {
  background: #fff5f5;
  color: #c92a2a;
  font-weight: 600;
}

@media (max-width: 600px) {
  .track-3d {
    gap: 6px;
    padding: 8px;
  }

  .track-3d__title {
    font-size: 14px;
  }

  .track-3d__button {
    padding: 6px 12px;
    font-size: 13px;
  }

  .track-3d__hint {
    max-width: calc(100% - 24px);
    border-radius: 12px;
  }
}

/* Маркеры фото создаются в JS: без :global scoped-стили до них не достанут */
:global(.track-3d__photo-marker) {
  display: block;
  width: 52px;
  height: 52px;
  padding: 0;
  overflow: hidden;
  border: 2px solid #f8fafc;
  border-radius: 50%;
  background: #e2e8f0;
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.4);
  cursor: pointer;
  transition: transform 0.15s ease;
}

:global(.track-3d__photo-marker:hover) {
  transform: scale(1.08);
}

:global(.track-3d__photo-marker img) {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* Карточка превью: вокруг снимка 5 px, а ободок — полупрозрачное стекло */
:global(.track-3d__photo-popup-card .maplibregl-popup-content) {
  padding: 5px;
  border: 1px solid rgba(255, 255, 255, 0.6);
  border-radius: 12px;
  background: rgba(248, 250, 252, 0.55);
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.3);
  backdrop-filter: blur(8px);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

/* Носик попапа — того же стеклянного цвета, что и ободок (сторона зависит от якоря) */
:global(.track-3d__photo-popup-card.maplibregl-popup-anchor-top .maplibregl-popup-tip),
:global(.track-3d__photo-popup-card.maplibregl-popup-anchor-top-left .maplibregl-popup-tip),
:global(.track-3d__photo-popup-card.maplibregl-popup-anchor-top-right .maplibregl-popup-tip) {
  border-bottom-color: rgba(248, 250, 252, 0.8);
}

:global(.track-3d__photo-popup-card.maplibregl-popup-anchor-bottom .maplibregl-popup-tip),
:global(.track-3d__photo-popup-card.maplibregl-popup-anchor-bottom-left .maplibregl-popup-tip),
:global(.track-3d__photo-popup-card.maplibregl-popup-anchor-bottom-right .maplibregl-popup-tip) {
  border-top-color: rgba(248, 250, 252, 0.8);
}

:global(.track-3d__photo-popup-card.maplibregl-popup-anchor-left .maplibregl-popup-tip) {
  border-right-color: rgba(248, 250, 252, 0.8);
}

:global(.track-3d__photo-popup-card.maplibregl-popup-anchor-right .maplibregl-popup-tip) {
  border-left-color: rgba(248, 250, 252, 0.8);
}

:global(.track-3d__photo-popup) {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* Кадр превью: стрелки стоят за пределами карточки, поэтому кадр — точка отсчёта */
:global(.track-3d__photo-popup-figure) {
  position: relative;
  line-height: 0;
}

/* Стрелка листания: тёмное стекло, полупрозрачное, но заметное на любом кадре */
:global(.track-3d__photo-popup-nav) {
  position: absolute;
  top: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  transform: translateY(-50%);
  border: 1px solid rgba(255, 255, 255, 0.6);
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.68);
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.4);
  color: #f8fafc;
  opacity: 0.9;
  cursor: pointer;
  backdrop-filter: blur(4px);
  transition: opacity 0.15s ease, background 0.15s ease;
}

/* Стрелки снаружи карточки: слева и справа от снимка, с зазором 8 px */
:global(.track-3d__photo-popup-nav--prev) {
  right: calc(100% + 8px);
}

:global(.track-3d__photo-popup-nav--next) {
  left: calc(100% + 8px);
}

:global(.track-3d__photo-popup-nav:hover) {
  background: rgba(15, 23, 42, 0.78);
  opacity: 1;
}

:global(.track-3d__photo-popup-nav:focus-visible) {
  outline: 2px solid #1c7ed6;
  outline-offset: 1px;
}

/* На тач-экранах стрелка крупнее: в 28 px палец не попадает */
@media (pointer: coarse) {
  :global(.track-3d__photo-popup-nav) {
    width: 34px;
    height: 34px;
  }
}

:global(.track-3d__photo-popup-image) {
  display: block;
  width: 100%;
  max-height: 190px;
  border-radius: 8px;
  object-fit: cover;
  cursor: zoom-in;
}

/* Снимок в превью — кнопка «на весь экран»: обводка нужна для клавиатуры */
:global(.track-3d__photo-popup-image:focus-visible) {
  outline: 2px solid #1c7ed6;
  outline-offset: 2px;
}

:global(.track-3d__photo-popup-caption) {
  margin: 0;
  color: #1e293b;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}

/* Вершина в 3D-виде трека: коралловая точка и подпись с названием над ней.
   Подпись меньше названия трека, клики пропускаем сквозь неё */
:global(.track-3d__summit) {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  pointer-events: none;
  white-space: nowrap;
}

:global(.track-3d__summit-label) {
  max-width: 140px;
  padding: 3px 8px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--night) 68%, transparent);
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, var(--surface) 22%, transparent),
    0 2px 8px color-mix(in srgb, var(--night) 30%, transparent);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  color: var(--surface);
  font-family: var(--f);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
  line-height: 1.3;
  text-overflow: ellipsis;
}

:global(.track-3d__summit-dot) {
  width: 9px;
  height: 9px;
  border: 1.5px solid #fff;
  border-radius: 50%;
  background: #ff6858;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.4);
}

/* Маркер точки с комментариями: коралловое облачко с числом, как на обычной карте */
:global(.track-3d__comment-marker) {
  position: relative;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--coral);
  box-shadow: var(--shadow-floating);
  color: var(--night);
  font-family: var(--f);
  font-size: 11px;
  font-weight: 800;
  line-height: 1;
  cursor: pointer;
  transition: transform 0.12s ease, background 0.12s ease;
}

:global(.track-3d__comment-marker::after) {
  position: absolute;
  bottom: -5px;
  left: 50%;
  width: 8px;
  height: 8px;
  background: var(--coral);
  border-right: 2px solid var(--surface);
  border-bottom: 2px solid var(--surface);
  content: '';
  transform: translateX(-50%) rotate(45deg);
}

:global(.track-3d__comment-marker:hover) {
  background: var(--lime);
  transform: scale(1.08);
}

:global(.track-3d__comment-marker:hover::after) {
  background: var(--lime);
}

:global(.track-3d__comment-marker:focus-visible) {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* Подсказка на линии «Комментировать это место» внутри стеклянной карточки */
:global(.track-3d__line-comment) {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-width: 220px;
  padding: 4px 6px;
}

:global(.track-3d__line-comment-hint) {
  margin: 0;
  color: var(--night);
  font-family: var(--f);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.35;
}

:global(.track-3d__line-comment-button) {
  padding: 5px 10px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font-family: var(--f);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.2;
  cursor: pointer;
}

:global(.track-3d__line-comment-button:hover) {
  filter: brightness(1.07);
}

:global(.track-3d__line-comment-button:focus-visible) {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* --- Снимок на весь экран -------------------------------------------------
   Тёмный фон во весь экран, снимок по центру, стрелки по краям, крестик справа
   сверху. z-index выше 3D-окна: модалка живёт внутри того же Teleport */
.track-3d__lightbox {
  --lightbox-max-h: min(calc(100dvh - 104px), 820px);
  position: fixed;
  inset: 0;
  z-index: 2600;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  /* Место под крестик и стрелки: снимок не упирается в них */
  padding: 64px 72px 40px;
  background: rgba(2, 6, 23, 0.92);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

/* Снимок со стрелками слева, комментарии справа: одна модалка, без второй.
   Высоту задаёт фото с подписью, панель комментариев тянется на ту же высоту */
.track-3d__lightbox-body {
  display: flex;
  align-items: stretch;
  justify-content: center;
  gap: 0;
  width: fit-content;
  max-width: min(1280px, 100%);
  max-height: var(--lightbox-max-h);
  min-height: 0;
}

.track-3d__lightbox-stage {
  position: relative;
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 0;
  padding: 0;
}

.track-3d__lightbox-figure {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  width: fit-content;
  max-width: 100%;
  max-height: var(--lightbox-max-h);
  margin: 0;
  min-height: 0;
}

.track-3d__lightbox-image {
  display: block;
  flex: 0 1 auto;
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: calc(var(--lightbox-max-h) - 34px);
  min-height: 0;
  margin: 0;
  border-radius: 10px 0 0 10px;
  object-fit: contain;
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.5);
}

.track-3d__lightbox-caption {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  gap: 4px 12px;
  width: 0;
  min-width: 100%;
  margin: 0;
  color: #e2e8f0;
  font-size: 14px;
  line-height: 1.4;
  text-align: center;
}

.track-3d__lightbox-comments-pane {
  position: relative;
  display: flex;
  flex: 0 0 min(360px, 34vw);
  align-self: stretch;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-radius: 0 14px 14px 0;
}

/* Панель внутри абсолютная: она не увеличивает высоту модалки, а ровно
   заполняет высоту фото с подписью */
.track-3d__lightbox-comments-pane :deep(.comment-panel-overlay) {
  position: absolute;
  inset: 0;
  z-index: auto;
}

.track-3d__lightbox-nav,
.track-3d__lightbox-close {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.6);
  color: #f8fafc;
  font: inherit;
  cursor: pointer;
  backdrop-filter: blur(4px);
  transition: background 0.15s ease;
}

.track-3d__lightbox-nav {
  top: 50%;
  width: 48px;
  height: 48px;
  transform: translateY(-50%);
}

.track-3d__lightbox-nav--prev {
  left: 12px;
}

.track-3d__lightbox-nav--next {
  right: 12px;
}

.track-3d__lightbox-close {
  top: 16px;
  right: 16px;
  width: 40px;
  height: 40px;
  font-size: 24px;
  line-height: 1;
}

.track-3d__lightbox-icon {
  display: block;
  width: 24px;
  height: 24px;
}

.track-3d__lightbox-nav:hover,
.track-3d__lightbox-close:hover {
  background: rgba(15, 23, 42, 0.9);
}

.track-3d__lightbox-nav:focus-visible,
.track-3d__lightbox-close:focus-visible {
  outline: 2px solid #93c5fd;
  outline-offset: 2px;
}

/* На узком экране фото сверху, комментарии снизу, стрелки меньше и жмутся к краям */
@media (max-width: 860px) {
  .track-3d__lightbox {
    align-items: stretch;
    padding: 56px 8px 12px;
  }

  .track-3d__lightbox-body {
    flex-direction: column;
    align-items: center;
    gap: 0;
    width: 100%;
    height: calc(100dvh - 68px);
    max-height: none;
  }

  .track-3d__lightbox-stage {
    flex: 1 1 0;
    width: 100%;
    max-width: 100%;
  }

  .track-3d__lightbox-figure {
    height: 100%;
    max-height: 100%;
    justify-content: flex-end;
    gap: 6px;
  }

  .track-3d__lightbox-image {
    max-height: calc(100% - 26px);
    border-radius: 10px 10px 0 0;
  }

  .track-3d__lightbox-comments-pane {
    flex: 1 1 0;
    align-self: stretch;
    width: 100%;
    border-radius: 14px 14px 0 0;
  }

  /* На узком экране стрелки уходят в верхнюю полосу, вне блоков фото и комментариев */
  .track-3d__lightbox-nav {
    top: 8px;
    width: 40px;
    height: 40px;
    transform: none;
  }

  .track-3d__lightbox-nav--prev {
    left: 12px;
  }

  .track-3d__lightbox-nav--next {
    right: 64px;
  }
}
</style>
