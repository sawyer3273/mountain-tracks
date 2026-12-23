// Вершины рядом с треком: именованные вершины OpenStreetMap выше 750 м, к
// которым трек подходит близко — ближе километра, а если таких нет, то ближе трёх
// километров. Расчёт чистый, без базы и сети: список вершин приходит из
// OpenStreetMap (server/utils/summitOsm.js), здесь — разбор высоты из тега ele,
// расстояние от вершины до линии трека, отбор и лимит на трек.
// Модуль общий для сервера и клиента: пороги для подписи на странице трека
// берутся отсюда же и не расходятся с серверным отбором.

// Ниже этой высоты вершины не показываем: сравниваем строго, ровно 750 м — ещё не гора
export const SUMMIT_MIN_ELEVATION_M = 750
// Больше этого числа вершин на трек не оставляем: в приоритете ближайшие к линии
export const SUMMIT_MAX_COUNT = 8
// Вершина считается пройденной рядом, если линия трека подходит к ней не дальше
// этого расстояния, метров
export const SUMMIT_NEAR_RADIUS_M = 1000
// Запасной радиус для долинных треков: если в километре от линии вершин нет,
// берём ближайшие в трёх километрах — иначе блок остался бы пустым, хотя горы
// вокруг есть (см. pickTrackSummitsWithFallback)
export const SUMMIT_FALLBACK_RADIUS_M = 3000
// Длина названия вершины — как у названия трека, только короче
export const SUMMIT_NAME_MAX_LENGTH = 80

// Метры в одном градусе широты — та же локальная проекция, что и в поиске
// привалов (shared/utils/restPoints.js): на расстояниях в километры погрешность
// незаметна, а считается она быстрее haversine
const METERS_PER_DEGREE = 111320

// Высота из тега ele OpenStreetMap: «2867», «2867 m», «2 867», «2143,5».
// null — числа нет, такую вершину не берём: порог по высоте проверить нечем
export function parseElevationM(value) {
  if (value === null || value === undefined) return null

  // Пробелы (в том числе неразрывные) между разрядами убираем, запятую
  // превращаем в точку: дальше достаточно взять первое число
  const text = String(value)
    .replace(/[\s\u00A0\u202F]+/g, '')
    .replace(',', '.')

  const match = text.match(/-?\d+(?:\.\d+)?/)
  if (!match) return null

  const meters = Number(match[0])

  return Number.isFinite(meters) ? meters : null
}

// Расстояние от точки до отрезка на плоскости, метры
function pointToSegmentM(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const lengthSq = dx * dx + dy * dy
  const t =
    lengthSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq)) : 0

  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

// Кратчайшее расстояние от вершины до линии трека, метры. Сегменты — в том же
// виде, что отдаёт parseGpxPoints: [[lon, lat, ...], ...]; Infinity — трека нет
export function summitDistanceToTrackM(lat, lon, segments) {
  const pointLat = Number(lat)
  const pointLon = Number(lon)
  if (!Number.isFinite(pointLat) || !Number.isFinite(pointLon)) return Infinity

  // Проекция вокруг самой вершины: трек ищется рядом с ней, поэтому одна общая
  // система координат на все сегменты
  const lonScale = METERS_PER_DEGREE * Math.cos((pointLat * Math.PI) / 180)
  let best = Infinity

  for (const segment of Array.isArray(segments) ? segments : []) {
    if (!Array.isArray(segment)) continue

    let previous = null

    for (const point of Array.isArray(segment) ? segment : []) {
      const x = (Number(point?.[0]) - pointLon) * lonScale
      const y = (Number(point?.[1]) - pointLat) * METERS_PER_DEGREE

      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        previous = null
        continue
      }

      // Одиночная точка сегмента тоже может оказаться ближайшей
      const pointDistance = Math.hypot(x, y)
      if (pointDistance < best) best = pointDistance

      if (previous) {
        const distance = pointToSegmentM(0, 0, previous.x, previous.y, x, y)
        if (distance < best) best = distance
      }

      previous = { x, y }
    }
  }

  return best
}

// Отбор вершин для трека: выше порога, с названием, не дальше радиуса от линии.
// Одна и та же гора может прийти из OSM дважды (точка и линия) — оставляем один
// раз. Сортируем по расстоянию до трека, при равенстве — выше и по алфавиту;
// лишние сверх лимита отбрасываем
export function pickTrackSummits(peaks, segments, options = {}) {
  const {
    minElevationM = SUMMIT_MIN_ELEVATION_M,
    radiusM = SUMMIT_NEAR_RADIUS_M,
    maxCount = SUMMIT_MAX_COUNT
  } = options

  const found = []
  const seen = new Set()

  for (const peak of Array.isArray(peaks) ? peaks : []) {
    const rawName = typeof peak?.name === 'string' ? peak.name.trim().replace(/\s+/g, ' ') : ''
    if (!rawName) continue

    const elevationM = Number(peak?.elevationM)
    if (!Number.isFinite(elevationM) || elevationM <= minElevationM) continue

    const lat = Number(peak?.lat)
    const lon = Number(peak?.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue

    const roundedElevation = Math.round(elevationM)
    const key = `${rawName.toLowerCase()}|${roundedElevation}`
    if (seen.has(key)) continue

    const distanceM = summitDistanceToTrackM(lat, lon, segments)
    if (!(distanceM <= radiusM)) continue

    seen.add(key)
    found.push({
      name:
        rawName.length > SUMMIT_NAME_MAX_LENGTH
          ? rawName.slice(0, SUMMIT_NAME_MAX_LENGTH).trim()
          : rawName,
      elevationM: roundedElevation,
      distanceM: Math.max(0, Math.round(distanceM)),
      lat,
      lon
    })
  }

  const limit = Math.max(0, Math.floor(Number(maxCount) || 0))

  return found
    .sort(
      (a, b) =>
        a.distanceM - b.distanceM ||
        b.elevationM - a.elevationM ||
        a.name.localeCompare(b.name, 'ru')
    )
    .slice(0, limit)
}

// Отбор для блока «Вершины рядом»: сначала вершины в километре от линии, а если
// там ни одной (трек идёт по долине, а вершины стоят на хребтах в стороне) —
// ближайшие в трёх километрах. Сортировка и лимит те же, что у pickTrackSummits
export function pickTrackSummitsWithFallback(peaks, segments) {
  const near = pickTrackSummits(peaks, segments)

  return near.length ? near : pickTrackSummits(peaks, segments, { radiusM: SUMMIT_FALLBACK_RADIUS_M })
}

// Список вершин из ответа сервера (метаданные трека, обзор, bbox): оставляем
// только записи с названием и координатами, числа приводим к числу. Пустой
// список — вершин нет или сервер их ещё не прислал
export function normalizeSummits(value) {
  if (!Array.isArray(value)) return []

  const list = []

  // null и пустая строка не числа: Number(null) дал бы 0, а это не координата
  const hasValue = (item) => item !== null && item !== undefined && item !== ''

  for (const item of value) {
    if (item === null || typeof item !== 'object') continue

    const name = typeof item.name === 'string' ? item.name.trim() : ''
    const lat = hasValue(item.lat) ? Number(item.lat) : NaN
    const lon = hasValue(item.lon) ? Number(item.lon) : NaN
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue

    const elevationM = hasValue(item.elevationM) ? Number(item.elevationM) : NaN
    const distanceM = hasValue(item.distanceM) ? Number(item.distanceM) : NaN

    list.push({
      id: typeof item.id === 'string' ? item.id : '',
      name,
      elevationM: Number.isFinite(elevationM) ? elevationM : null,
      distanceM: Number.isFinite(distanceM) ? distanceM : null,
      lat,
      lon
    })
  }

  return list
}

// Координаты вершин с проверкой чисел: null и пустая строка не ноль. Общий шаг
// для точек охвата карты: вершина стоит в стороне от линии (до километра), и без
// неё в охвате метка вершины осталась бы за краем кадра
function summitCoords(summits) {
  const list = []

  const hasValue = (item) => item !== null && item !== undefined && item !== ''

  for (const summit of Array.isArray(summits) ? summits : []) {
    if (summit === null || typeof summit !== 'object') continue

    const lat = hasValue(summit.lat) ? Number(summit.lat) : NaN
    const lon = hasValue(summit.lon) ? Number(summit.lon) : NaN
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue

    list.push({ lat, lon })
  }

  return list
}

// Точки вершин для охвата Leaflet — [lat, lon]
export function summitLatLngPoints(summits) {
  return summitCoords(summits).map(({ lat, lon }) => [lat, lon])
}

// Точки вершин для охвата MapLibre — [lon, lat]
export function summitLonLatPoints(summits) {
  return summitCoords(summits).map(({ lat, lon }) => [lon, lat])
}
