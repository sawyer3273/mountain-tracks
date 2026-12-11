// Точки трека для карты: сервер сам разбирает GPX и отдаёт готовые координаты.
// Полноценный XML-парсер здесь не нужен (и новых зависимостей не требует): GPX —
// машинный формат, поэтому точки находим регулярным выражением.
// Клиенту остаётся только нарисовать то, что пришло: мегабайты XML в браузер
// не уходят и DOMParser с togeojson там больше не работают.

// По умолчанию — каждая пятая точка
const DEFAULT_POINT_STEP = 5

// Треки, нарисованные вручную, состоят из кликов: точек в них немного, но каждая —
// вершина рисунка, и шаг 5 съедал бы до 80% линии. Такие треки отдаём целиком,
// пока они укладываются в лимит (400 точек — это ~9 КБ JSON, экономить нечего)
export const MAX_FULL_POINTS = 400

// Шаг прореживания — та же настройка, что и у клиента (NUXT_PUBLIC_TRACK_POINT_STEP):
// 1 — все точки, пустое или некорректное значение — значение по умолчанию
export function resolvePointStep(value) {
  if (value === null || value === undefined || value === '') return DEFAULT_POINT_STEP

  const step = Math.floor(Number(value))

  return Number.isFinite(step) && step >= 1 ? step : DEFAULT_POINT_STEP
}

const POINT_TAG_RE = /<(?:trkpt|rtept)\b/gi

// Сколько точек в GPX: считаем сами теги, не разбирая файл в массивы — для
// мегабайтных треков это в разы дешевле полного разбора
export function countGpxPoints(gpx) {
  return String(gpx ?? '').match(POINT_TAG_RE)?.length ?? 0
}

// Шаг прореживания именно для этого трека: короткие треки (нарисованные вручную
// в редакторе) отдаём целиком, длинные — с шагом из настроек приложения
export function pointStepForGpx(gpx, configuredValue) {
  return countGpxPoints(gpx) <= MAX_FULL_POINTS ? 1 : resolvePointStep(configuredValue)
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

// Точки трека из редактора: [lon, lat, ele, time], где ele/time могут быть null.
// Формат совпадает с parseGpxTrack, только массивом — так ответ редактору и тело
// сохранения короче в разы
export function formatEditorSegments(segments) {
  return (Array.isArray(segments) ? segments : []).map((points) =>
    (Array.isArray(points) ? points : []).map((point) => [
      Number(point?.lon),
      Number(point?.lat),
      Number.isFinite(point?.ele) ? Number(point.ele) : null,
      Number.isFinite(point?.time) ? Number(point.time) : null
    ])
  )
}

function escapeXml(value) {
  return String(value ?? '').replace(
    /[<>&'"]/g,
    (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[char]
  )
}

// Высота без хвостовых нулей: 1234.5 вместо 1234.500000
function formatElevation(value) {
  return String(Math.round(value * 1000) / 1000)
}

// GPX из отредактированных точек: сегменты и точки идут в том же порядке, что и
// в редакторе. Время пишем ISO, высоту — только если она известна
export function formatGpxFromTrackSegments(segments, name = '') {
  const body = (Array.isArray(segments) ? segments : [])
    .map((points) => {
      const items = points.map(([lon, lat, ele, time]) => {
        const parts = []

        if (Number.isFinite(ele)) parts.push(`<ele>${formatElevation(ele)}</ele>`)
        if (Number.isFinite(time)) parts.push(`<time>${new Date(time).toISOString()}</time>`)

        const latText = Number(lat).toFixed(7)
        const lonText = Number(lon).toFixed(7)

        return `<trkpt lat="${latText}" lon="${lonText}">${parts.join('')}</trkpt>`
      })

      return `<trkseg>${items.join('')}</trkseg>`
    })
    .join('')

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Mountain Tracks" xmlns="http://www.topografix.com/GPX/1/1">',
    `<trk><name>${escapeXml(name)}</name>${body}</trk>`,
    '</gpx>'
  ].join('\n')
}

