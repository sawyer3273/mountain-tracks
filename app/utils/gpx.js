import { gpx as gpxToGeoJSON } from '@tmcw/togeojson'

// Работа с GPX на клиенте: разбор текста в сегменты для карты и обратная сборка.
// Файловые операции (чтение File) остаются в компонентах, здесь только работа с текстом.

// Колебания высотомера меньше этого значения считаем шумом и не суммируем в набор высоты
const ELEVATION_NOISE_M = 1
const EARTH_RADIUS_KM = 6371.0088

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

// Длина и набор высоты по сегментам [lon, lat, ele]
export function calculateStats(segments) {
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

// Название трека из самого GPX: тег <name> у трека, запасной вариант — из метаданных
function readGpxName(xml) {
  const element = xml.querySelector('trk > name') ?? xml.querySelector('metadata > name')

  return element?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
}

// Разбираем текст GPX в сегменты [lon, lat, ele] и считаем метрики.
// Тексты ошибок — для пользователя: их показывает загрузчик файлов как есть
export function parseGpx(text) {
  const xml = new DOMParser().parseFromString(text, 'text/xml')

  if (xml.querySelector('parsererror')) {
    throw new Error('не корректный GPX')
  }

  const segments = collectSegments(gpxToGeoJSON(xml))

  if (!segments.length) {
    throw new Error('в файле не найдено ни одного трека')
  }

  return { segments, name: readGpxName(xml), ...calculateStats(segments) }
}

// Ключевые точки трека для подбора названия: где начался маршрут и где его высшая точка.
// В GPX может не быть высот — тогда highest будет null: вершину не ищем, а район
// подбирается по точке старта
export function findKeyPoints(segments) {
  const [start] = segments.find((segment) => segment.length) ?? []

  let highest = null

  for (const segment of segments) {
    for (const point of segment) {
      const elevation = point[2]
      if (!Number.isFinite(elevation)) continue

      if (!highest || elevation > highest.elevation) {
        highest = { lat: point[1], lon: point[0], elevation }
      }
    }
  }

  return {
    start: start ? { lat: start[1], lon: start[0] } : null,
    highest: highest ? { lat: highest.lat, lon: highest.lon } : null
  }
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function formatPoint([lon, lat, ele]) {
  const elevation = Number.isFinite(ele) ? `<ele>${ele}</ele>` : ''

  return `      <trkpt lat="${lat}" lon="${lon}">${elevation}</trkpt>`
}

// Собираем GPX обратно из сегментов: нужно, чтобы перенести треки,
// сохранённые в localStorage старой версии, на сервер
export function buildGpx({ name, segments }) {
  const tracks = segments
    .map(
      (segment) => `  <trk>
    <name>${escapeXml(name)}</name>
    <trkseg>
${segment.map(formatPoint).join('\n')}
    </trkseg>
  </trk>`
    )
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Mountain Tracks" xmlns="http://www.topografix.com/GPX/1/1">
${tracks}
</gpx>
`
}
