// Общая основа 3D-карт на MapLibre GL: подложка OSM, источник высот (raster-dem),
// тени рельефа, небо и вспомогательная геометрия. Модуль нужен и 3D-виду одного
// трека (Track3D.vue), и режиму «все треки в 3D» (AllTracks3D.vue): стиль карты,
// константы и расчёты живут здесь, чтобы не расходиться в двух копиях.
// MapLibre в модуль не импортируется — его динамически грузят сами компоненты.

export const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors'
// Адрес плиток высот, если в runtimeConfig ничего не задано (Terrarium)
export const FALLBACK_ELEVATION_URL
  = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
export const OSM_SOURCE_ID = 'osm'
export const ELEVATION_SOURCE_ID = 'elevation'
export const ELEVATION_TILE_SIZE = 256
export const ELEVATION_MAX_ZOOM = 14
// Выше 1.3 рельеф «взрывается»: склоны перекрывают друг друга и трек теряется
export const TERRAIN_EXAGGERATION = 1.3
// Сколько ждём плитки высот, прежде чем сказать, что рельеф не загрузился
export const RELIEF_TIMEOUT = 8000
// Столько ошибок плиток высот подряд (и ни одной загруженной) — рельеф считаем недоступным
export const RELIEF_FAILURES = 3
export const RELIEF_ERROR_MESSAGE = 'Не удалось загрузить рельеф'
// Плитки не грузим все разом: на мобильной сети это забивает канал
export const MAX_PARALLEL_TILES = 8
// Начальный вид: наклон камеры и отступ, чтобы трек не лип к краям
export const START_PITCH = 60
// Обзор всех треков наклоняем слабее: иначе дальние линии уходят за горизонт
export const OVERVIEW_PITCH = 55
export const FIT_PADDING = 40
export const OVERVIEW_PADDING = 48
// Облёт трека: 20 секунд от старта до финиша
export const FLIGHT_DURATION = 20000
export const FLIGHT_PITCH = 70
// Курсор облёта: глянцевый шарик в текущей точке камеры
export const FLIGHT_CURSOR_ID = 'flight-cursor'
export const FLIGHT_CURSOR_SIZE = 24
export const FLIGHT_CURSOR_PIXEL_RATIO = 2
// Шарик синий: на оранжевом треке и белом снегу он читается лучше любого оттенка линии
export const CURSOR_COLOR = '#1c7ed6'
export const CURSOR_DARK_COLOR = '#0b3d91'

// Адрес плиток высот — из runtimeConfig (по умолчанию Terrarium)
export function elevationTilesUrl(value) {
  return value || FALLBACK_ELEVATION_URL
}

// Адрес плиток высот без подстановок (…/terrarium/): по нему узнаём ошибки рельефа
// среди прочих — сравнение с хостом задевало бы любые адреса того же домена
export function elevationNeedle(url) {
  return String(url ?? '').split('{z}')[0]
}

// Границы набора точек: [[minLon, minLat], [maxLon, maxLat]]
export function trackBounds(points) {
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

// Объединённые границы нескольких bbox — стартовый вид обзора всех треков
export function unionBounds(list) {
  let minLon = Infinity
  let minLat = Infinity
  let maxLon = -Infinity
  let maxLat = -Infinity

  for (const bbox of list) {
    if (!Array.isArray(bbox) || bbox.length !== 2) continue

    const [[west, south], [east, north]] = bbox
    if (west < minLon) minLon = west
    if (south < minLat) minLat = south
    if (east > maxLon) maxLon = east
    if (north > maxLat) maxLat = north
  }

  return Number.isFinite(minLon) ? [[minLon, minLat], [maxLon, maxLat]] : null
}


// Курс от точки к точке; null — точки совпали и направления нет
export function bearingBetween(from, to) {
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
export function buildFlightPath(points) {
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
export function pointAt(path, distance) {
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
export function smoothAngle(current, target, factor) {
  const delta = ((target - current + 540) % 360) - 180

  return (current + delta * factor + 360) % 360
}

// Начальный курс камеры — вдоль трека. Берём точку примерно на четверти пути:
// на коротком отрезке курс скачет от изломов
export function trackBearing(points) {
  if (!Array.isArray(points) || points.length < 2) return 0

  const path = buildFlightPath(points)

  return bearingBetween(points[0], pointAt(path, path.total * 0.25)) ?? 0
}

// Курсор облёта: пустой источник до старта и одна точка во время облёта
export function flightCursorGeoJson(center) {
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


// Слой курсора: шарик поверх трека. Он не наклоняется — при наклоне камеры
// должен остаться круглым
export function flightCursorLayer() {
  return {
    id: FLIGHT_CURSOR_ID,
    type: 'symbol',
    source: FLIGHT_CURSOR_ID,
    layout: {
      'icon-image': FLIGHT_CURSOR_ID,
      'icon-size': 1,
      'icon-pitch-alignment': 'viewport',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true
    }
  }
}

// Тени рельефа поверх подложки: без них 3D-объём почти не читается
export function hillshadeLayer() {
  return {
    id: 'hillshade',
    type: 'hillshade',
    source: ELEVATION_SOURCE_ID,
    paint: {
      'hillshade-exaggeration': 0.35,
      'hillshade-shadow-color': '#3f3a33',
      'hillshade-highlight-color': '#ffffff',
      'hillshade-accent-color': '#8a7f6d'
    }
  }
}

// Стиль 3D-карты: растровый OSM + высоты (raster-dem) + тени + небо.
// sources и layers — то, что рисует конкретный вид (трек, все треки, курсор)
export function map3dStyle({ elevationUrl, sources = {}, layers = [], withFlightCursor = false } = {}) {
  return {
    version: 8,
    sources: {
      [OSM_SOURCE_ID]: {
        type: 'raster',
        tiles: [OSM_URL],
        tileSize: 256,
        maxzoom: 19,
        attribution: OSM_ATTRIBUTION
      },
      [ELEVATION_SOURCE_ID]: {
        type: 'raster-dem',
        tiles: [elevationTilesUrl(elevationUrl)],
        tileSize: ELEVATION_TILE_SIZE,
        encoding: 'terrarium',
        maxzoom: ELEVATION_MAX_ZOOM
      },
      ...sources,
      ...(withFlightCursor
        ? { [FLIGHT_CURSOR_ID]: { type: 'geojson', data: flightCursorGeoJson() } }
        : {})
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#e8eef4' } },
      { id: OSM_SOURCE_ID, type: 'raster', source: OSM_SOURCE_ID },
      hillshadeLayer(),
      ...layers,
      ...(withFlightCursor ? [flightCursorLayer()] : [])
    ],
    terrain: {
      source: ELEVATION_SOURCE_ID,
      // Не выше 1.3: сильнее рельеф искажается и трек «тонет» в склонах
      exaggeration: TERRAIN_EXAGGERATION
    },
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

// Иконку курсора рисуем в canvas: сторонние картинки не нужны.
// Глянцевый шарик — радиальный градиент, светлый ободок, блик и мягкая тень под ним
export function addFlightCursorImage(map) {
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

