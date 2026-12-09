// Геометрия для привязки фото к трекам: расстояния до ломаной, bbox и порядок
// точек. Всё считается в метрах на локальной равнопромежуточной проекции —
// на дистанциях в сотни метров (радиус привязки) ошибка ничтожна.

export type LonLat = [number, number]
export type Bbox = [[number, number], [number, number]]

export const EARTH_RADIUS_M = 6371008.8
const DEG_TO_RAD = Math.PI / 180
// Длина одного градуса меридиана. Для параллели умножаем на cos(широты)
export const METERS_PER_DEGREE = (Math.PI * EARTH_RADIUS_M) / 180

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD
  const dLng = (lng2 - lng1) * DEG_TO_RAD
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLng / 2) ** 2

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)))
}

// Расстояние от точки до отрезка a-b в метрах
export function distanceToSegmentMeters(
  lat: number,
  lng: number,
  a: LonLat,
  b: LonLat
): number {
  const mPerDegLng = METERS_PER_DEGREE * Math.cos(lat * DEG_TO_RAD)
  const ax = (a[0] - lng) * mPerDegLng
  const ay = (a[1] - lat) * METERS_PER_DEGREE
  const bx = (b[0] - lng) * mPerDegLng
  const by = (b[1] - lat) * METERS_PER_DEGREE
  const dx = bx - ax
  const dy = by - ay
  const lengthSq = dx * dx + dy * dy
  // Точка проецируется на прямую; параметр t обрезаем отрезком
  const t = lengthSq > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / lengthSq)) : 0

  return Math.hypot(ax + dx * t, ay + dy * t)
}

// Минимальное расстояние до ломаной; Infinity — если линия пустая
export function distanceToLineMeters(lat: number, lng: number, line: LonLat[]): number {
  if (!Array.isArray(line) || line.length === 0) return Number.POSITIVE_INFINITY
  if (line.length === 1) return haversineMeters(lat, lng, line[0][1], line[0][0])

  let best = Number.POSITIVE_INFINITY

  for (let index = 1; index < line.length; index += 1) {
    const distance = distanceToSegmentMeters(lat, lng, line[index - 1], line[index])
    if (distance < best) best = distance
  }

  return best
}

// Минимальное расстояние до набора линий (трек может состоять из сегментов)
export function distanceToLinesMeters(lat: number, lng: number, lines: LonLat[][]): number {
  let best = Number.POSITIVE_INFINITY

  for (const line of lines) {
    const distance = distanceToLineMeters(lat, lng, line)
    if (distance < best) best = distance
  }

  return best
}

// bbox в формате, который уже хранится у треков: [[minLon, minLat], [maxLon, maxLat]]
export function bboxOfCoords(coords: LonLat[]): Bbox | null {
  if (!Array.isArray(coords) || coords.length === 0) return null

  let minLon = Number.POSITIVE_INFINITY
  let minLat = Number.POSITIVE_INFINITY
  let maxLon = Number.NEGATIVE_INFINITY
  let maxLat = Number.NEGATIVE_INFINITY

  for (const [lon, lat] of coords) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
    if (lon < minLon) minLon = lon
    if (lat < minLat) minLat = lat
    if (lon > maxLon) maxLon = lon
    if (lat > maxLat) maxLat = lat
  }

  if (!Number.isFinite(minLon) || !Number.isFinite(minLat)) return null

  return [
    [minLon, minLat],
    [maxLon, maxLat]
  ]
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

export function parseBbox(value: unknown): Bbox | null {
  const data = typeof value === 'string' ? safeJson(value) : value
  if (!Array.isArray(data) || data.length !== 2) return null

  const [[minLon, minLat], [maxLon, maxLat]] = data

  if (![minLon, minLat, maxLon, maxLat].every((item) => typeof item === 'number' && Number.isFinite(item))) {
    return null
  }

  return [
    [minLon, minLat],
    [maxLon, maxLat]
  ]
}

// Упрощённая линия трека из базы: JSON [[[lon, lat], ...], ...]
export function parseLines(value: unknown): LonLat[][] {
  const data = typeof value === 'string' ? safeJson(value) : value
  if (!Array.isArray(data)) return []

  const lines: LonLat[][] = []

  for (const rawLine of data) {
    if (!Array.isArray(rawLine)) continue

    const line: LonLat[] = []

    for (const point of rawLine) {
      if (!Array.isArray(point) || point.length < 2) continue

      const [lon, lat] = point
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue

      line.push([lon, lat])
    }

    if (line.length) lines.push(line)
  }

  return lines
}

// bbox, расширенный на meters: грубый фильтр по индексу (userId, lat, lng)
export function expandBboxMeters(bbox: Bbox, meters: number): Bbox {
  const [[minLon, minLat], [maxLon, maxLat]] = bbox
  const latSpan = meters / METERS_PER_DEGREE
  const cos = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180)
  const lngSpan = meters / (METERS_PER_DEGREE * Math.max(0.01, Math.abs(cos)))

  return [
    [minLon - lngSpan, minLat - latSpan],
    [maxLon + lngSpan, maxLat + latSpan]
  ]
}

export function pointInBbox(bbox: Bbox, lng: number, lat: number): boolean {
  return lng >= bbox[0][0] && lng <= bbox[1][0] && lat >= bbox[0][1] && lat <= bbox[1][1]
}

// bbox вокруг точки: используется для грубого отбора фото-соседей
export function bboxAround(lat: number, lng: number, meters: number): Bbox {
  return expandBboxMeters(
    [
      [lng, lat],
      [lng, lat]
    ],
    meters
  )
}

// Порядок точек для трека из группы фото: по времени съёмки, а если времени нет
// хотя бы у одной точки — жадно по ближайшему соседу
export function orderPoints<T extends { lat: number; lng: number; takenAt?: string | null }>(
  points: T[]
): T[] {
  const list = [...points]
  if (list.length < 2) return list

  if (list.every((point) => Boolean(point.takenAt))) {
    return list.sort((a, b) => String(a.takenAt).localeCompare(String(b.takenAt)))
  }

  const ordered = list.slice(0, 1)
  const rest = list.slice(1)

  while (rest.length) {
    const last = ordered[ordered.length - 1]
    let bestIndex = 0
    let bestDistance = Number.POSITIVE_INFINITY

    for (let index = 0; index < rest.length; index += 1) {
      const distance = haversineMeters(last.lat, last.lng, rest[index].lat, rest[index].lng)
      if (distance < bestDistance) {
        bestDistance = distance
        bestIndex = index
      }
    }

    ordered.push(rest.splice(bestIndex, 1)[0])
  }

  return ordered
}


