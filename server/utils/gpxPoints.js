// Точки трека для карты: сервер сам разбирает GPX и отдаёт готовые координаты.
// Полноценный XML-парсер здесь не нужен (и новых зависимостей не требует): GPX —
// машинный формат, поэтому точки находим регулярным выражением.
// Клиенту остаётся только нарисовать то, что пришло: мегабайты XML в браузер
// не уходят и DOMParser с togeojson там больше не работают.

// По умолчанию — каждая пятая точка
const DEFAULT_POINT_STEP = 5

// Шаг прореживания — та же настройка, что и у клиента (NUXT_PUBLIC_TRACK_POINT_STEP):
// 1 — все точки, пустое или некорректное значение — значение по умолчанию
export function resolvePointStep(value) {
  if (value === null || value === undefined || value === '') return DEFAULT_POINT_STEP

  const step = Math.floor(Number(value))

  return Number.isFinite(step) && step >= 1 ? step : DEFAULT_POINT_STEP
}

// Точка трека или маршрута: <trkpt .../> , <trkpt ...>...</trkpt> , <rtept ...>
const POINT_RE = /<(?:trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:trkpt|rtept)\s*>)/gi
const LAT_RE = /\blat\s*=\s*"([^"]*)"|\blat\s*=\s*'([^']*)'/i
const LON_RE = /\blon\s*=\s*"([^"]*)"|\blon\s*=\s*'([^']*)'/i
const ELE_RE = /<ele[^>]*>\s*([^<]+?)\s*<\/ele\s*>/i
const TIME_RE = /<time[^>]*>\s*([^<]+?)\s*<\/time\s*>/i

function attribute(regexp, attrs) {
  const match = regexp.exec(attrs)
  if (!match) return Number.NaN

  return Number(match[1] ?? match[2])
}

// Одна точка в том же виде, что и на клиенте: [lon, lat, ele] без высоты —
// [lon, lat]. Нечисловые координаты пропускаем
function readPoint(attrs, body) {
  const lon = attribute(LON_RE, attrs)
  const lat = attribute(LAT_RE, attrs)

  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null

  const elevation = Number(ELE_RE.exec(body ?? '')?.[1] ?? Number.NaN)

  return Number.isFinite(elevation) ? [lon, lat, elevation] : [lon, lat]
}

// Точки одного сегмента: каждая N-я, последняя — всегда
function readSegment(text, step) {
  const points = []
  let last = null
  let index = 0

  for (const match of text.matchAll(POINT_RE)) {
    const point = readPoint(match[1] ?? '', match[2])
    if (!point) continue

    last = point
    if (index % step === 0) points.push(point)

    index += 1
  }

  // Без последней точки линия обрывается раньше, чем заканчивается трек
  if (last && points[points.length - 1] !== last) points.push(last)

  return points
}

// Сегменты трека (и маршруты <rte>) по порядку; слишком короткие не нужны карте
export function parseGpxPoints(gpx, step = 1) {
  const text = typeof gpx === 'string' ? gpx : ''
  const segments = []

  // Каждый сегмент начинается с <trkseg>, маршрут — с <rte>: текста после тега
  // достаточно, чтобы вычитать точки именно этого сегмента
  for (const part of text.split(/<(?:trkseg|rte)\b[^>]*>/i).slice(1)) {
    const points = readSegment(part, step)
    if (points.length > 1) segments.push(points)
  }

  return segments
}

// JSON для карты — компактно, без пробелов: это самое большое тело в приложении
export function formatPointsPayload(segments) {
  return `{"segments":${JSON.stringify(segments)}}`
}

// Все точки с высотами и временем — для метрик трека при загрузке: дистанция,
// набор высоты и время в движении считаются по всем точкам, без прореживания
export function parseGpxTrack(gpx) {
  const segments = []

  for (const part of String(gpx ?? '').split(/<(?:trkseg|rte)\b[^>]*>/i).slice(1)) {
    const points = []

    for (const match of part.matchAll(POINT_RE)) {
      const attrs = match[1] ?? ''
      const lon = attribute(LON_RE, attrs)
      const lat = attribute(LAT_RE, attrs)

      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue

      const body = match[2] ?? ''
      const elevation = Number(ELE_RE.exec(body)?.[1] ?? Number.NaN)
      const time = Date.parse(TIME_RE.exec(body)?.[1] ?? '')

      points.push({
        lon,
        lat,
        // Без <ele> высота неизвестна: такая точка в набор высоты не попадает
        ele: Number.isFinite(elevation) ? elevation : null,
        // Время — в миллисекундах; без <time> отрезки не участвуют в расчёте скорости
        time: Number.isFinite(time) ? time : null
      })
    }

    if (points.length > 1) segments.push(points)
  }

  return segments
}
