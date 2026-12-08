<script setup>
// 3D-вид трека на MapLibre GL: рельеф из raster-dem, тени, небо и облёт по линии.
// MapLibre и его CSS грузим динамически в onMounted: в серверный бандл и в основную
// Leaflet-карту они не попадают, окно создаётся только на клиенте.
const props = defineProps({
  // Точки трека по сегментам: [lon, lat, ele]
  segments: { type: Array, default: () => [] },
  // Название трека — в заголовке окна
  name: { type: String, default: '' }
})

const emit = defineEmits(['close'])

const config = useRuntimeConfig()

const FALLBACK_ELEVATION_URL
  = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
// Адрес плиток высот — из runtimeConfig (по умолчанию Terrarium)
const ELEVATION_URL = config.public.elevationTilesUrl || FALLBACK_ELEVATION_URL
const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ELEVATION_TILE_SIZE = 256
const ELEVATION_MAX_ZOOM = 14
const TERRAIN_EXAGGERATION = 1.3
// Сколько ждём плитки высот, прежде чем сказать, что рельеф не загрузился
const RELIEF_TIMEOUT = 8000
// Столько ошибок плиток высот подряд (и ни одной загруженной) — рельеф считаем недоступным
const RELIEF_FAILURES = 3
// Облёт трека: 20 секунд от старта до финиша
const FLIGHT_DURATION = 20000
const FLIGHT_PITCH = 70
// Начальный вид: наклон камеры и отступ, чтобы трек не лип к краям
const START_PITCH = 60
const FIT_PADDING = 40
// Трек: яркая линия с белой обводкой снизу — читается на любом рельефе
const TRACK_COLOR = '#ff4d00'
const TRACK_WIDTH = 4
const CASING_COLOR = '#ffffff'
const CASING_WIDTH = 7
const START_COLOR = '#2f9e44'
const FINISH_COLOR = '#e03131'
// Курсор пролёта: глянцевый шарик в текущей точке камеры
const FLIGHT_CURSOR_ID = 'flight-cursor'
const FLIGHT_CURSOR_SIZE = 24
const FLIGHT_CURSOR_PIXEL_RATIO = 2
// Шарик синий: на оранжевом треке и белом снегу он читается лучше любого оттенка линии
const CURSOR_COLOR = '#1c7ed6'
const CURSOR_DARK_COLOR = '#0b3d91'

// Адрес плиток высот без подстановок (…/terrarium/): по нему узнаём ошибки рельефа
// среди прочих — сравнение с хостом задевало бы любые адреса того же домена
const ELEVATION_NEEDLE = ELEVATION_URL.split('{z}')[0]

const containerEl = ref(null)
const closeButtonEl = ref(null)
// Карта ещё создаётся: показываем подсказку вместо пустого прямоугольника
const isLoading = ref(true)
// 3D-карту вообще не удалось поднять (нет модуля, нечего рисовать)
const loadError = ref('')
// Рельеф не загрузился: остаёмся на обычной карте без 3D и теней
const reliefError = ref('')
const isReady = ref(false)
const isFlying = ref(false)

const dialogLabel = computed(() => (props.name ? `3D-вид трека ${props.name}` : '3D-вид трека'))

// Линии трека без высоты: MapLibre сам кладёт их на рельеф
const trackLines = computed(() =>
  props.segments
    .filter((segment) => Array.isArray(segment) && segment.length > 1)
    .map((segment) => segment.map(([lon, lat]) => [lon, lat]))
)

const trackPoints = computed(() => trackLines.value.flat())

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

// Курсор пролёта: пустой источник до старта и одна точка во время облёта
function flightCursorGeoJson(center) {
  if (!center) return { type: 'FeatureCollection', features: [] }

  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: center }
    }]
  }
}

let maplibregl = null
let map = null
let reliefTimer = null
let reliefLoaded = false
let reliefFailures = 0
let flightPath = null
let flightFrame = null
let flightStartedAt = 0
let flightBearing = 0
let flightZoom = 12
let isUnmounted = false
let previousOverflow = ''

// Границы трека: [[minLon, minLat], [maxLon, maxLat]]
function trackBounds(points) {
  let minLon = Infinity
  let minLat = Infinity
  let maxLon = -Infinity
  let maxLat = -Infinity

  for (const [lon, lat] of points) {
    if (lon < minLon) minLon = lon
    if (lon > maxLon) maxLon = lon
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  }

  return [[minLon, minLat], [maxLon, maxLat]]
}

// Курс от точки к точке; null — точки совпали и направления нет
function bearingBetween(from, to) {
  const toRad = Math.PI / 180
  const [lon1, lat1] = from
  const [lon2, lat2] = to
  const dLon = (lon2 - lon1) * toRad
  const y = Math.sin(dLon) * Math.cos(lat2 * toRad)
  const x
    = Math.cos(lat1 * toRad) * Math.sin(lat2 * toRad)
    - Math.sin(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.cos(dLon)

  if (!x && !y) return null

  return (Math.atan2(y, x) * (180 / Math.PI) + 360) % 360
}

// Длины вдоль трека считаем в «плоских» градусах со сжатием по долготе: этого хватает,
// чтобы камера шла по линии равномерно
function buildFlightPath(points) {
  const lengths = [0]

  for (let index = 1; index < points.length; index += 1) {
    const [prevLon, prevLat] = points[index - 1]
    const [lon, lat] = points[index]
    const dLat = lat - prevLat
    const dLon = (lon - prevLon) * Math.cos(((lat + prevLat) / 2) * (Math.PI / 180))

    lengths.push(lengths[index - 1] + Math.hypot(dLat, dLon))
  }

  return { points, lengths, total: lengths[lengths.length - 1] }
}

// Точка на расстоянии distance от начала трека
function pointAt(path, distance) {
  const { points, lengths, total } = path

  if (!total) return points[0]

  const target = Math.min(Math.max(distance, 0), total)
  let index = 1

  while (index < lengths.length - 1 && lengths[index] < target) index += 1

  const span = lengths[index] - lengths[index - 1] || 1
  const ratio = (target - lengths[index - 1]) / span
  const [prevLon, prevLat] = points[index - 1]
  const [lon, lat] = points[index]

  return [prevLon + (lon - prevLon) * ratio, prevLat + (lat - prevLat) * ratio]
}

// Доворачиваем камеру по кратчайшей дуге: без сглаживания на изломах трека её дёргает
function smoothAngle(current, target, factor) {
  const delta = ((target - current + 540) % 360) - 180

  return (current + delta * factor + 360) % 360
}

// Начальный курс камеры — вдоль трека. Берём точку примерно на четверти пути:
// на коротком отрезке курс скачет от изломов
function trackBearing(points) {
  if (points.length < 2) return 0

  const path = buildFlightPath(points)

  return bearingBetween(points[0], pointAt(path, path.total * 0.25)) ?? 0
}

// Стиль 3D-карты: растровый OSM + высоты (raster-dem) + тени + небо
function mapStyle() {
  return {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: [OSM_URL],
        tileSize: 256,
        maxzoom: 19,
        attribution: '© OpenStreetMap contributors'
      },
      elevation: {
        type: 'raster-dem',
        tiles: [ELEVATION_URL],
        tileSize: ELEVATION_TILE_SIZE,
        encoding: 'terrarium',
        maxzoom: ELEVATION_MAX_ZOOM
      },
      track: { type: 'geojson', data: trackGeoJson.value },
      'track-points': { type: 'geojson', data: pointsGeoJson.value },
      [FLIGHT_CURSOR_ID]: { type: 'geojson', data: flightCursorGeoJson() }
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#e8eef4' } },
      { id: 'osm', type: 'raster', source: 'osm' },
      // Тени рельефа поверх подложки: без них 3D-объём почти не читается
      {
        id: 'hillshade',
        type: 'hillshade',
        source: 'elevation',
        paint: {
          'hillshade-exaggeration': 0.35,
          'hillshade-shadow-color': '#3f3a33',
          'hillshade-highlight-color': '#ffffff',
          'hillshade-accent-color': '#8a7f6d'
        }
      },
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
      },
      // Курсор пролёта: шарик поверх трека, повторяет точку камеры
      {
        id: FLIGHT_CURSOR_ID,
        type: 'symbol',
        source: FLIGHT_CURSOR_ID,
        layout: {
          'icon-image': FLIGHT_CURSOR_ID,
          'icon-size': 1,
          // Шарик не наклоняем: при наклоне камеры он должен остаться круглым
          'icon-pitch-alignment': 'viewport',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true
        }
      }
    ],
    terrain: { source: 'elevation', exaggeration: TERRAIN_EXAGGERATION },
    // Небо (Sky). В MapLibre GL 6 небо задаётся свойством стиля, а не слоем:
    // светлая дымка у горизонта и голубое небо над ним
    sky: {
      'sky-color': '#7cb8ea',
      'sky-horizon-blend': 0.5,
      'horizon-color': '#eef4fa',
      'horizon-fog-blend': 0.6,
      'fog-color': '#dfe9f3',
      'fog-ground-blend': 0.85
    }
  }
}

// Подгоняем камеру под трек; duration 0 — сразу, без анимации (первый вид)
// pitch снимаем, когда рельефа нет: в плоском виде сверху трек виден целиком
function fitToTrack(duration = 700, pitch = START_PITCH) {
  if (!map) return

  const points = trackPoints.value

  if (!points.length) return

  map.fitBounds(trackBounds(points), {
    padding: FIT_PADDING,
    pitch,
    bearing: pitch ? trackBearing(points) : 0,
    duration
  })
}

function clearReliefTimer() {
  if (!reliefTimer) return

  window.clearTimeout(reliefTimer)
  reliefTimer = null
}

// Ждём плитки высот: ничего не пришло за RELIEF_TIMEOUT — рельеф считаем недоступным
function startReliefTimer() {
  clearReliefTimer()
  reliefTimer = window.setTimeout(() => {
    reliefTimer = null
    if (reliefLoaded) return

    failRelief()
  }, RELIEF_TIMEOUT)
}

// Рельеф не пришёл: сообщение + обычная карта без 3D и теней
function failRelief() {
  if (reliefError.value) return

  reliefError.value = 'Не удалось загрузить рельеф'
  clearReliefTimer()
  stopFlight()
  // Кнопки и первый вид нужны и без рельефа — окно остаётся рабочей картой
  prepareView()
  isLoading.value = false
  clearReliefTimer()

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

// Ошибки плиток: рельеф узнаём по источнику или по адресу плиток высот в тексте ошибки
function onMapError(event) {
  const sourceId = event?.sourceId ?? event?.source?.id
  const text = `${event?.error?.message ?? ''} ${event?.error?.url ?? ''}`
  const isRelief = sourceId === 'elevation' || sourceId === 'terrain'
    || (ELEVATION_NEEDLE && text.includes(ELEVATION_NEEDLE))

  if (!isRelief) return
  // Одна ошибка ничего не значит: отменённые запросы (камера уехала при облёте или
  // сбросе вида) MapLibre тоже отдаёт ошибкой с пустым статусом, а уже загруженная
  // плитка доказывает, что рельеф работает
  if (reliefLoaded) return

  reliefFailures += 1
  if (reliefFailures >= RELIEF_FAILURES) failRelief()
}

// Первая загруженная плитка высот — рельеф работает, таймер больше не нужен
function onSourceData(event) {
  if (reliefLoaded) return
  if (event?.sourceId !== 'elevation' && event?.sourceId !== 'terrain') return
  // Считаем рельеф пришедшим и по одной плитке: ждать весь источник не нужно
  if (!event.tile && !event.isSourceLoaded) return

  reliefLoaded = true
  clearReliefTimer()
}

let viewPrepared = false

// Трек в кадре: карта создаётся подогнанной, но контейнер мог быть ещё не размечен
function isTrackInView() {
  const points = trackPoints.value

  if (!map || points.length < 2) return true

  const view = map.getBounds()

  if (!view) return false

  const [[west, south], [east, north]] = trackBounds(points)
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
  addFlightCursorImage()
  // Подгоняем только если вид не сошёлся: лишний прыжок отменяет запрос плиток высот
  if (!isTrackInView()) fitToTrack(0)
  // Облёт ведём чуть ближе, чем общий вид: иначе рельефа в кадре почти нет
  flightZoom = Math.min(15, Math.max(11.5, map.getZoom() + 1))
  startReliefTimer()
}

// Иконку курсора рисуем в canvas: сторонние картинки не нужны.
// Глянцевый шарик — радиальный градиент, светлый ободок, блик и мягкая тень под ним
function addFlightCursorImage() {
  if (!map || map.hasImage(FLIGHT_CURSOR_ID)) return

  const ratio = FLIGHT_CURSOR_PIXEL_RATIO
  const size = FLIGHT_CURSOR_SIZE * ratio
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')

  if (!ctx) return

  canvas.width = size
  canvas.height = size

  const middle = size / 2
  const radius = size * 0.3

  // Тень: сплющенный круг, поэтому рисуем его через scale, а не отдельным эллипсом
  ctx.save()
  ctx.translate(middle, middle + radius * 1.08)
  ctx.scale(1, 0.34)
  const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 0.95)
  shadow.addColorStop(0, 'rgba(16, 24, 32, 0.42)')
  shadow.addColorStop(0.6, 'rgba(16, 24, 32, 0.2)')
  shadow.addColorStop(1, 'rgba(16, 24, 32, 0)')
  ctx.fillStyle = shadow
  ctx.beginPath()
  ctx.arc(0, 0, radius * 0.95, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Шарик: свет у верхнего левого края, к нижнему правому цвет уходит в тёмный
  const ball = ctx.createRadialGradient(
    middle - radius * 0.35,
    middle - radius * 0.4,
    radius * 0.08,
    middle,
    middle,
    radius * 1.05
  )
  ball.addColorStop(0, '#d6ecff')
  ball.addColorStop(0.35, CURSOR_COLOR)
  ball.addColorStop(0.85, CURSOR_DARK_COLOR)
  ball.addColorStop(1, '#062a63')
  ctx.fillStyle = ball
  ctx.beginPath()
  ctx.arc(middle, middle, radius, 0, Math.PI * 2)
  ctx.fill()

  // Светлый ободок отделяет шарик от пёстрого рельефа
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'
  ctx.lineWidth = 1.5 * ratio
  ctx.stroke()

  // Глянцевый блик — размытое пятно у верхнего левого края
  const gloss = ctx.createRadialGradient(
    middle - radius * 0.34,
    middle - radius * 0.42,
    0,
    middle - radius * 0.34,
    middle - radius * 0.42,
    radius * 0.62
  )
  gloss.addColorStop(0, 'rgba(255, 255, 255, 0.95)')
  gloss.addColorStop(0.45, 'rgba(255, 255, 255, 0.45)')
  gloss.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = gloss
  ctx.beginPath()
  ctx.arc(middle, middle, radius, 0, Math.PI * 2)
  ctx.fill()

  map.addImage(
    FLIGHT_CURSOR_ID,
    ctx.getImageData(0, 0, size, size),
    { pixelRatio: ratio }
  )
}

// Курсор в текущей точке облёта: едет вместе с камерой по линии трека
function moveFlightCursor(center) {
  const source = map?.getSource(FLIGHT_CURSOR_ID)

  if (!source) return

  source.setData(flightCursorGeoJson(center))
}

function clearFlightCursor() {
  const source = map?.getSource(FLIGHT_CURSOR_ID)

  if (!source) return

  source.setData(flightCursorGeoJson())
}

// Облёт: камера идёт по точкам трека 20 секунд, но не мешает пользователю
function stopFlight() {
  if (flightFrame) window.cancelAnimationFrame(flightFrame)

  flightFrame = null
  flightPath = null
  isFlying.value = false
  clearFlightCursor()
}

function stepFlight(now) {
  flightFrame = null

  if (!map || !flightPath) {
    stopFlight()

    return
  }

  const progress = Math.min(1, (now - flightStartedAt) / FLIGHT_DURATION)
  const distance = flightPath.total * progress
  const center = pointAt(flightPath, distance)
  // Курс смотрим чуть вперёд по треку — камера «едет» вдоль линии, а не боком
  const aheadBearing = bearingBetween(center, pointAt(flightPath, distance + flightPath.total * 0.02))

  if (aheadBearing !== null) flightBearing = smoothAngle(flightBearing, aheadBearing, 0.12)

  // Без рельефа наклон камеры даёт пустое небо у горизонта — летим сверху
  map.jumpTo({
    center,
    bearing: flightBearing,
    pitch: reliefError.value ? 0 : FLIGHT_PITCH,
    zoom: flightZoom
  })
  // Курсор-шарик едет вместе с камерой по линии трека
  moveFlightCursor(center)

  if (progress >= 1) {
    stopFlight()

    return
  }

  flightFrame = window.requestAnimationFrame(stepFlight)
}

function startFlight() {
  if (!map) return

  const path = buildFlightPath(trackPoints.value)

  if (!path.total) return

  stopFlight()

  flightPath = path
  flightStartedAt = performance.now()
  flightBearing = bearingBetween(path.points[0], pointAt(path, path.total * 0.03))
    ?? map.getBearing()
  isFlying.value = true
  flightFrame = window.requestAnimationFrame(stepFlight)
}

function toggleFlight() {
  if (isFlying.value) {
    stopFlight()

    return
  }

  startFlight()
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
          bounds: trackBounds(points),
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

  map.on('sourcedata', onSourceData)
  map.on('error', onMapError)
  // Пользователь сам взялся за камеру — облёт больше не нужен. События камеры
  // (zoomstart/rotatestart) для этого не годятся: их же вызывает сам облёт
  map.on('dragstart', stopFlight)
  map.on('wheel', stopFlight)
  map.on('dblclick', stopFlight)

  // Плитки высот могли не начать грузиться вовсе — на этот случай таймер уже идёт
  startReliefTimer()
}

function onKeydown(event) {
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

  if (!hasTrack.value) {
    isLoading.value = false
    loadError.value = 'В треке нет точек для 3D-вида'

    return
  }

  try {
    // maplibre-gl и его CSS — только на клиенте и только когда 3D-вид открыт
    const [module] = await Promise.all([
      import('maplibre-gl'),
      // CSS MapLibre — тем же шагом: до открытия окна он не нужен
      import('maplibre-gl/dist/maplibre-gl.css')
    ])

    maplibregl = module.default ?? module

    // В сборке import.meta.url указывает на чанк приложения, и MapLibre не находит
    // свой файл воркера рядом с собой: подставляем адрес, который отдаёт сборщик
    try {
      const workerModule = await import('maplibre-gl/dist/maplibre-gl-worker.mjs?url')

      maplibregl.setWorkerUrl?.(workerModule.default ?? workerModule)
    } catch {
      // Не вышло — MapLibre поищет воркер рядом со своим модулем (так работает в dev)
    }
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
  clearReliefTimer()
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
</style>
