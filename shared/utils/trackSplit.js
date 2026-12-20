// Разделение трека на части по выбранным точкам. Модуль общий для сервера и
// браузера: по нему строится превью и собираются новые треки при сохранении.
//
// Сегменты — массивы точек [lon, lat, ele?, time?] (лишние поля сохраняются).
// Точка-граница попадает в обе соседние части: так линии сходятся без разрыва,
// а каждая часть остаётся самостоятельным треком с полным набором точек.

export const MAX_TRACK_SPLITS = 50
export const SPLIT_NAME_MAX_LENGTH = 120

export const SPLIT_PART_COLORS = [
  '#e8590c',
  '#1971c2',
  '#2b8a3e',
  '#9c36b5',
  '#c2255c',
  '#0c8599',
  '#5c940d',
  '#d9480f',
  '#3b5bdb',
  '#ae3ec9',
  '#f08c00',
  '#087f5b'
]

const EARTH_RADIUS_M = 6371008.8

function isFinitePoint(point) {
  return Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
}

function toRadians(degrees) {
  return (degrees * Math.PI) / 180
}

// Расстояние между точками [lon, lat] в метрах — та же формула гаверсинусов,
// что в метриках и профиле высоты
function distanceM([lon1, lat1], [lon2, lat2]) {
  const dLat = toRadians(lat2 - lat1)
  const dLon = toRadians(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)))
}

function normalizePosition(position) {
  if (!position || typeof position !== 'object') return null

  const segment = position.segment
  const index = position.index

  if (!Number.isInteger(segment) || segment < 0 || !Number.isInteger(index) || index < 0) {
    return null
  }

  return { segment, index }
}

function comparePositions(a, b) {
  return a.segment - b.segment || a.index - b.index
}

export function countTrackPoints(segments) {
  let total = 0

  for (const segment of Array.isArray(segments) ? segments : []) {
    if (Array.isArray(segment)) total += segment.length
  }

  return total
}

// Точка, по которой можно разрезать трек: она должна быть внутри сегмента,
// а не его началом или концом — иначе одна из частей останется без линии
export function isSplitPositionAllowed(segments, position) {
  const normalized = normalizePosition(position)
  if (!normalized) return false

  const list = Array.isArray(segments) ? segments : []
  const segment = list[normalized.segment]

  if (!Array.isArray(segment)) return false
  if (normalized.index <= 0 || normalized.index >= segment.length - 1) return false

  return isFinitePoint(segment[normalized.index])
}

// Части трека после разрезов. Возвращает либо { ok: true, parts }, либо
// { ok: false, error } — текст ошибки показывается пользователю как есть.
export function splitTrackSegments(segments, positions) {
  const list = Array.isArray(segments) ? segments : []
  const rawPositions = Array.isArray(positions) ? positions : []

  if (!rawPositions.length) {
    return { ok: false, error: 'Добавьте хотя бы одну точку разделения', parts: [] }
  }

  if (rawPositions.length > MAX_TRACK_SPLITS) {
    return {
      ok: false,
      error: `Нельзя разделить трек больше чем на ${MAX_TRACK_SPLITS + 1} частей`,
      parts: []
    }
  }

  const normalized = []
  const seen = new Set()

  for (const raw of rawPositions) {
    const position = normalizePosition(raw)

    if (!position) {
      return { ok: false, error: 'Некорректная точка разделения', parts: [] }
    }

    const key = `${position.segment}:${position.index}`

    if (seen.has(key)) {
      return { ok: false, error: 'Точки разделения повторяются', parts: [] }
    }

    if (!isSplitPositionAllowed(list, position)) {
      return {
        ok: false,
        error: 'Точку разделения нельзя поставить на край трека или вне линии',
        parts: []
      }
    }

    seen.add(key)
    normalized.push(position)
  }

  normalized.sort(comparePositions)

  const boundariesBySegment = new Map()
  for (const position of normalized) {
    if (!boundariesBySegment.has(position.segment)) boundariesBySegment.set(position.segment, [])
    boundariesBySegment.get(position.segment).push(position.index)
  }

  const parts = [{ segments: [], pointCount: 0 }]

  const pushSegment = (segment) => {
    // Сегменты из одной точки не рисуются и не дают линии: как и парсер GPX,
    // пропускаем их, чтобы не получить часть-пустышку
    if (!Array.isArray(segment) || segment.length < 2) return

    const current = parts[parts.length - 1]
    current.segments.push(segment)
    current.pointCount += segment.length
  }

  for (let segmentIndex = 0; segmentIndex < list.length; segmentIndex++) {
    const segment = list[segmentIndex]
    const boundaries = boundariesBySegment.get(segmentIndex) ?? []

    if (!boundaries.length) {
      pushSegment(segment)
      continue
    }

    if (!Array.isArray(segment) || segment.length < 2) continue

    let start = 0

    for (const boundaryIndex of boundaries) {
      // Конец текущей части — на границе включительно
      pushSegment(segment.slice(start, boundaryIndex + 1))
      // Следующая часть начинается с той же границы: общая точка не теряется
      parts.push({ segments: [], pointCount: 0 })
      start = boundaryIndex
    }

    pushSegment(segment.slice(start))
  }

  for (const part of parts) {
    if (!part.segments.length || part.pointCount < 2) {
      return { ok: false, error: 'Часть трека получилась короче двух точек', parts: [] }
    }
  }

  return {
    ok: true,
    parts: parts.map((part) => ({
      segments: part.segments,
      pointCount: part.pointCount
    }))
  }
}

// Накопительное расстояние от начала трека для каждой точки: по нему точка
// профиля высоты превращается в позицию в сегментах и обратно
export function buildTrackDistanceIndex(segments) {
  const list = Array.isArray(segments) ? segments : []
  const distances = new Array(list.length)
  let totalM = 0

  for (let segmentIndex = 0; segmentIndex < list.length; segmentIndex++) {
    const segment = list[segmentIndex]

    if (!Array.isArray(segment) || !segment.length) {
      distances[segmentIndex] = []
      continue
    }

    const segmentDistances = new Array(segment.length)
    segmentDistances[0] = totalM

    for (let i = 1; i < segment.length; i++) {
      const previous = segment[i - 1]
      const point = segment[i]

      if (isFinitePoint(previous) && isFinitePoint(point)) {
        totalM += distanceM(previous, point)
      }

      segmentDistances[i] = totalM
    }

    distances[segmentIndex] = segmentDistances
  }

  return { distances, totalM }
}

export function trackDistanceAtPosition(distanceIndex, position) {
  const normalized = normalizePosition(position)
  if (!normalized || !distanceIndex) return null

  const segmentDistances = distanceIndex.distances?.[normalized.segment]
  const value = segmentDistances?.[normalized.index]

  return Number.isFinite(value) ? value : null
}

function nearestEligiblePoint(segments, distanceIndex, candidateScore) {
  const list = Array.isArray(segments) ? segments : []
  const index = distanceIndex ?? buildTrackDistanceIndex(list)
  let best = null

  for (let segmentIndex = 0; segmentIndex < list.length; segmentIndex++) {
    const segment = list[segmentIndex]
    if (!Array.isArray(segment) || segment.length < 3) continue

    for (let pointIndex = 1; pointIndex < segment.length - 1; pointIndex++) {
      const point = segment[pointIndex]
      if (!isFinitePoint(point)) continue

      const position = { segment: segmentIndex, index: pointIndex }
      const score = candidateScore(point, position)

      if (score === null || !Number.isFinite(score)) continue
      if (best && score >= best.score) continue

      best = {
        score,
        position,
        point,
        trackDistanceM: trackDistanceAtPosition(index, position) ?? 0
      }
    }
  }

  return best
}

// Ближайшая к клику точка, по которой можно разрезать трек. lat/lon — координаты
// клика; расстояния считаем в метрах, чтобы выбор не зависел от масштаба карты
export function nearestSplitPoint(segments, lat, lon, distanceIndex = null) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null

  const list = Array.isArray(segments) ? segments : []
  const index = distanceIndex ?? buildTrackDistanceIndex(list)
  const best = nearestEligiblePoint(list, index, (point) => {
    return distanceM([lon, lat], point)
  })

  if (!best) return null

  return {
    position: best.position,
    point: best.point,
    trackDistanceM: best.trackDistanceM,
    distanceM: best.score
  }
}

// Ближайшая к месту на профиле высоты точка (по расстоянию от старта). В отличие
// от nearestSplitPoint не зависит от координат клика и работает при нажатии на график
export function nearestSplitPointByDistance(segments, targetDistanceM, distanceIndex = null) {
  if (!Number.isFinite(targetDistanceM)) return null

  const list = Array.isArray(segments) ? segments : []
  const index = distanceIndex ?? buildTrackDistanceIndex(list)
  const best = nearestEligiblePoint(list, index, (point, position) => {
    const pointDistance = trackDistanceAtPosition(index, position)
    return pointDistance === null ? null : Math.abs(pointDistance - targetDistanceM)
  })

  if (!best) return null

  return {
    position: best.position,
    point: best.point,
    trackDistanceM: best.trackDistanceM
  }
}

// Показатели части для превью в окне разделения. Настоящие метрики новых треков
// всё равно пересчитает сервер по GPX; здесь нужны только числа для списка
export function splitPartStats(segments) {
  const list = Array.isArray(segments) ? segments : []
  let distance = 0
  let ascent = 0
  let descent = 0
  let pointCount = 0
  let firstTime = null
  let lastTime = null

  for (const segment of list) {
    if (!Array.isArray(segment)) continue

    let previous = null

    for (const point of segment) {
      if (!isFinitePoint(point)) {
        previous = null
        continue
      }

      pointCount += 1

      if (previous) distance += distanceM(previous, point)

      if (
        previous &&
        Number.isFinite(previous[2]) &&
        Number.isFinite(point[2])
      ) {
        const delta = point[2] - previous[2]
        if (delta > 0) ascent += delta
        else descent -= delta
      }

      if (Number.isFinite(point[3])) {
        if (firstTime === null) firstTime = point[3]
        lastTime = point[3]
      }

      previous = point
    }
  }

  const durationMin =
    firstTime !== null && lastTime !== null && lastTime >= firstTime
      ? (lastTime - firstTime) / 60000
      : null

  return {
    distanceKm: distance / 1000,
    ascentM: Math.round(ascent),
    descentM: Math.round(descent),
    durationMin,
    pointCount
  }
}

// Название части по умолчанию: к исходному названию добавляется номер, чтобы
// новые треки сразу отличались в списке
export function defaultSplitPartName(baseName, index) {
  const number = Number.isInteger(index) && index >= 0 ? index + 1 : 1
  const base = typeof baseName === 'string' ? baseName.trim() : ''

  if (!base) return `Часть ${number}`

  const suffix = ` — часть ${number}`
  const maxBase = Math.max(1, SPLIT_NAME_MAX_LENGTH - suffix.length)
  const trimmedBase = base.length > maxBase ? base.slice(0, maxBase).trimEnd() : base

  return `${trimmedBase}${suffix}`
}
