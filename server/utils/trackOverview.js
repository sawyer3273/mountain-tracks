import { parseGpxPoints } from './gpxPoints.js'

// Упрощённая геометрия трека для обзора всех треков. Полные точки в браузер
// не уходят: при сохранении трека считаем линию по Дугласу–Пекеру и её bbox,
// а старым трекам считаем их лениво при первом запросе /api/tracks/overview.
// Линия хранится в метаданных рядом с остальными полями трека.

// Допуск в градусах: ~0.0001° — это около 11 м, рельеф и повороты тропы видны,
// а линия остаётся короткой
export const SIMPLIFY_TOLERANCE = 0.0001
// Больше 300 точек на трек обзору не нужны: столько же рисует линия на экране
export const MAX_OVERVIEW_POINTS = 300
// Уровни детализации для карты всех треков: на мелком масштабе важна форма
// маршрута, на среднем — основные повороты, на крупном — обычная геометрия обзора
export const LOD_LOW_TOLERANCE = 0.01
export const LOD_LOW_MAX_POINTS = 60
export const LOD_MID_TOLERANCE = 0.002
export const LOD_MID_MAX_POINTS = 160
// Координаты в метаданных — с точностью ~1 м: этого хватает, а индекс не пухнет
const COORD_SCALE = 1e5

function roundCoord(value) {
  return Math.round(value * COORD_SCALE) / COORD_SCALE
}

function roundPoint([lon, lat]) {
  return [roundCoord(lon), roundCoord(lat)]
}

// Квадрат расстояния от точки до отрезка в «плоских» градусах: долготу сжимаем
// по косинусу широты, иначе на севере допуск по долготе был бы слишком грубым
function squaredDistance(point, start, end, lonScale) {
  const [x, y] = [point[0] * lonScale, point[1]]
  const [x1, y1] = [start[0] * lonScale, start[1]]
  const [x2, y2] = [end[0] * lonScale, end[1]]
  const dx = x2 - x1
  const dy = y2 - y1
  const lengthSquared = dx * dx + dy * dy

  if (!lengthSquared) {
    const ddx = x - x1
    const ddy = y - y1

    return ddx * ddx + ddy * ddy
  }

  // Проекция точки на отрезок, зажатая его концами
  let t = ((x - x1) * dx + (y - y1) * dy) / lengthSquared
  t = Math.max(0, Math.min(1, t))

  const ddx = x - (x1 + t * dx)
  const ddy = y - (y1 + t * dy)

  return ddx * ddx + ddy * ddy
}

function midLatitude(points) {
  let min = Infinity
  let max = -Infinity

  for (const [, lat] of points) {
    if (lat < min) min = lat
    if (lat > max) max = lat
  }

  return ((min + max) / 2) * (Math.PI / 180)
}

// Дуглас–Пекер без рекурсии: длинный трек не должен переполнять стек.
// Точки внутри допуска выбрасываем, концы отрезка остаются всегда
export function simplifyLine(points, tolerance = SIMPLIFY_TOLERANCE) {
  if (!Array.isArray(points) || points.length <= 2) return Array.isArray(points) ? points : []

  const lonScale = Math.cos(midLatitude(points))
  const toleranceSquared = tolerance * tolerance
  const keep = new Uint8Array(points.length)
  const stack = [[0, points.length - 1]]

  keep[0] = 1
  keep[points.length - 1] = 1

  while (stack.length) {
    const [first, last] = stack.pop()
    let farthest = -1
    let maxDistance = 0

    for (let index = first + 1; index < last; index += 1) {
      const distance = squaredDistance(points[index], points[first], points[last], lonScale)

      if (distance > maxDistance) {
        maxDistance = distance
        farthest = index
      }
    }

    if (farthest !== -1 && maxDistance > toleranceSquared) {
      keep[farthest] = 1
      stack.push([first, farthest], [farthest, last])
    }
  }

  return points.filter((_, index) => keep[index])
}

// Крайний случай: даже с увеличенным допуском точек слишком много — берём каждую вторую
function halveLine(points) {
  if (points.length <= 2) return points

  const result = [points[0]]

  for (let index = 2; index < points.length - 1; index += 2) result.push(points[index])

  result.push(points[points.length - 1])

  return result
}

function countPoints(lines) {
  return lines.reduce((sum, line) => sum + line.length, 0)
}

// В обзор попадают только линии и только с округлёнными координатами
function toOverviewLines(lines) {
  return lines
    .filter((line) => line.length > 1)
    .map((line) => line.map(roundPoint))
}

// Упрощаем все сегменты трека и укладываемся в лимит точек: сначала растёт допуск,
// потом линии прореживаются равномерно. Пустые сегменты в обзор не попадают.
// Короткие треки (нарисованные вручную в редакторе) не упрощаем вовсе: точек в них
// немного, а каждая — вершина рисунка, которую допуск 11 м выбрасывал бы зазря
export function simplifySegmentsTo(
  segments,
  { tolerance = SIMPLIFY_TOLERANCE, maxPoints = MAX_OVERVIEW_POINTS } = {}
) {
  const lines = (Array.isArray(segments) ? segments : [])
    .filter((line) => Array.isArray(line) && line.length > 1)

  if (!lines.length) return []

  if (countPoints(lines) <= maxPoints) return toOverviewLines(lines)

  let currentTolerance = tolerance
  let result = lines.map((line) => simplifyLine(line, currentTolerance))
  let guard = 0

  while (countPoints(result) > maxPoints && guard < 8) {
    currentTolerance *= 2
    result = lines.map((line) => simplifyLine(line, currentTolerance))
    guard += 1
  }

  guard = 0
  while (countPoints(result) > maxPoints && guard < 12) {
    result = result.map(halveLine)
    guard += 1
  }

  return toOverviewLines(result)
}

export function simplifySegments(segments) {
  return simplifySegmentsTo(segments, {
    tolerance: SIMPLIFY_TOLERANCE,
    maxPoints: MAX_OVERVIEW_POINTS
  })
}

// Границы линии: [[minLon, minLat], [maxLon, maxLat]] или null, если точек нет
export function boundsOf(lines) {
  let minLon = Infinity
  let minLat = Infinity
  let maxLon = -Infinity
  let maxLat = -Infinity

  for (const line of lines) {
    for (const [lon, lat] of line) {
      if (lon < minLon) minLon = lon
      if (lon > maxLon) maxLon = lon
      if (lat < minLat) minLat = lat
      if (lat > maxLat) maxLat = lat
    }
  }

  if (!Number.isFinite(minLon)) return null

  return [[roundCoord(minLon), roundCoord(minLat)], [roundCoord(maxLon), roundCoord(maxLat)]]
}

// Колонки геометрии для записи в таблицу треков: одна форма и для загрузки,
// и для бэкфилла старых записей скриптом
export function geometryColumns(built) {
  const coords = built?.coords ?? []
  const bbox = built?.bbox ?? null

  return {
    bbox: bbox ? JSON.stringify(bbox) : null,
    simplifiedCoords: coords.length ? JSON.stringify(coords) : null,
    geomLow: built?.geomLow?.length ? JSON.stringify(built.geomLow) : null,
    geomMid: built?.geomMid?.length ? JSON.stringify(built.geomMid) : null,
    minLat: bbox ? bbox[0][1] : null,
    maxLat: bbox ? bbox[1][1] : null,
    minLon: bbox ? bbox[0][0] : null,
    maxLon: bbox ? bbox[1][0] : null
  }
}

// Упрощённая линия и bbox по GPX: всё, что нужно обзору всех треков.
// Bbox считаем по исходным точкам, а не по упрощённой линии: упрощение может
// срезать крайнюю вершину, и трек выпал бы из выборки по видимой области
export function buildTrackOverview(gpx) {
  const segments = parseGpxPoints(gpx, 1)
  const coords = simplifySegments(segments)

  if (!coords.length) return { coords: [], bbox: null }

  return { coords, bbox: boundsOf(segments) }
}

// Полный набор геометрии для карты всех треков: обычная линия обзора, две
// упрощённые версии для дальнего и среднего масштаба и числовые границы.
// Bbox считается по исходным точкам — по нему строится индексный поиск
export function buildTrackGeometry(gpx) {
  const segments = parseGpxPoints(gpx, 1)
  const coords = simplifySegments(segments)
  const bbox = segments.length ? boundsOf(segments) : null

  if (!bbox || !coords.length) return { coords: [], bbox: null, geomLow: [], geomMid: [] }

  return {
    coords,
    bbox,
    geomLow: simplifySegmentsTo(segments, {
      tolerance: LOD_LOW_TOLERANCE,
      maxPoints: LOD_LOW_MAX_POINTS
    }),
    geomMid: simplifySegmentsTo(segments, {
      tolerance: LOD_MID_TOLERANCE,
      maxPoints: LOD_MID_MAX_POINTS
    })
  }
}

// Проверка того, что пришло из индекса: старые записи полей не имеют,
// а испорченные значения лучше пересчитать заново
export function isValidOverviewCoords(value) {
  return Array.isArray(value)
    && value.length > 0
    && value.every(
      (line) =>
        Array.isArray(line)
        && line.length > 1
        && line.every(
          (point) =>
            Array.isArray(point)
            && point.length === 2
            && Number.isFinite(point[0])
            && Number.isFinite(point[1])
        )
    )
}

export function isValidBbox(value) {
  return Array.isArray(value)
    && value.length === 2
    && value.every(
      (corner) =>
        Array.isArray(corner)
        && corner.length === 2
        && Number.isFinite(corner[0])
        && Number.isFinite(corner[1])
    )
}
