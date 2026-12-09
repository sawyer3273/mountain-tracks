// Общая загрузка треков на клиенте: свои треки и треки других пользователей
// приходят одинаково — метаданные списком плюс готовые точки для карты.
// Точки отдаёт сервер (/points) и он же их прореживает, поэтому GPX в браузер
// не скачивается и не разбирается: карта сразу получает сегменты.
import { isTrackDateSource } from '#shared/utils/trackDate'

// Сколько треков тянем одновременно: тяжёлые треки приходят сжатыми, но пачками всё равно дешевле
export const LOAD_CONCURRENCY = 3

export function isUnauthorized(error) {
  return (error?.status ?? error?.statusCode) === 401
}

// Серверные ошибки отдаём как { ok: false, message } — текст уже на русском
export function toMessage(error, fallback) {
  const message = error?.data?.message

  return typeof message === 'string' && message ? message : fallback
}

// Ответ сервера проверяем ещё раз: из-за одной битой точки карта падать не должна
function normalizeSegments(value) {
  if (!Array.isArray(value)) return []

  return value
    .map((segment) =>
      Array.isArray(segment)
        ? segment.filter(
            (point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
          )
        : []
    )
    .filter((segment) => segment.length > 1)
}

// Число из метаданных или null: у треков прошлой версии новых полей ещё нет
function numberOrNull(value) {
  const number = Number(value)

  return value === null || value === undefined || !Number.isFinite(number) ? null : number
}

// Метаданные сервера → трек для карты. Длину, набор высоты, время в движении и
// калории считает сервер при загрузке (см. server/utils/trackMetrics.js), дату похода
// он же и определяет (см. shared/utils/trackDate.js).
// У треков прошлой версии длина лежит в lengthKm, а метрик калорий нет — оценку тогда
// считает карточка по сохранённым длине и набору высоты. Даты похода там тоже нет:
// карточка покажет дату записи (createdAt)
export function trackFromMeta(meta) {
  return {
    id: meta.id,
    name: meta.name,
    createdAt: meta.createdAt,
    startedAt: typeof meta.startedAt === 'string' ? meta.startedAt : null,
    dateSource: isTrackDateSource(meta.dateSource) ? meta.dateSource : null,
    distanceKm: numberOrNull(meta.distanceKm ?? meta.lengthKm) ?? 0,
    ascentM: numberOrNull(meta.ascentM) ?? 0,
    movingTimeMin: numberOrNull(meta.movingTimeMin),
    kcal: numberOrNull(meta.kcal),
    kcalActive: numberOrNull(meta.kcalActive),
    timeEstimated: meta.timeEstimated === true,
    segments: []
  }
}

// Метаданные с сервера + точки для карты. Длина и набор высоты берутся из метаданных:
// их посчитал при загрузке трека parseGpx по всем точкам, прореживание их не касается
export async function hydrateTrack(meta, pointsUrl) {
  const track = trackFromMeta(meta)

  try {
    const { segments } = await $fetch(pointsUrl)

    track.segments = normalizeSegments(segments)
  } catch {
    // Файл мог не сохраниться или не разобраться: трек остаётся в списке, но без линии
  }

  return track
}

// Список метаданных + точки треков небольшими пачками, чтобы не забивать разом сеть и память
export async function fetchTracks(listUrl, pointsUrlFor) {
  const { tracks: metas } = await $fetch(listUrl)
  const list = Array.isArray(metas) ? metas : []
  const hydrated = new Array(list.length)
  let cursor = 0

  async function worker() {
    while (cursor < list.length) {
      const index = cursor++
      hydrated[index] = await hydrateTrack(list[index], pointsUrlFor(list[index]))
    }
  }

  await Promise.all(Array.from({ length: Math.min(LOAD_CONCURRENCY, list.length) }, worker))

  return hydrated
}

// Поиск треков по названию среди всех пользователей: панель списка показывает найденное
// вместо своих треков, поэтому у строки должен быть владелец. Сервер отдаёт только
// метаданные и не больше своего лимита строк — точки не докачиваем, линий на карте у
// найденных треков нет
export async function searchAllTracks(query) {
  const { tracks, total, limit } = await $fetch('/api/tracks/search', { query: { q: query } })
  const list = (Array.isArray(tracks) ? tracks : []).map((meta) => ({
    ...trackFromMeta(meta),
    ownerId: typeof meta?.ownerId === 'string' ? meta.ownerId : '',
    ownerName: typeof meta?.ownerName === 'string' ? meta.ownerName : ''
  }))

  return {
    tracks: list,
    total: Number(total) || list.length,
    limit: Number(limit) || list.length
  }
}

// Одна линия упрощённой геометрии: [lon, lat] без высоты
function normalizeLine(value) {
  if (!Array.isArray(value)) return []

  return value.filter(
    (point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
  )
}

// Границы по линиям: страховка на случай, если сервер bbox не прислал
function boundsOfLines(lines) {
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

  return Number.isFinite(minLon) ? [[minLon, minLat], [maxLon, maxLat]] : null
}

function normalizeBbox(value, lines) {
  if (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(
      (corner) =>
        Array.isArray(corner) && Number.isFinite(corner[0]) && Number.isFinite(corner[1])
    )
  ) {
    return value
  }

  return boundsOfLines(lines)
}

// Один трек обзора: сервер отдаёт упрощённую линию (coords) и bbox.
// Треки без линии (файл потерялся) на карту не попадают
function overviewFromServer(value) {
  if (value === null || typeof value !== 'object') return null
  if (typeof value.id !== 'string' || typeof value.name !== 'string') return null

  const lines = (Array.isArray(value.coords) ? value.coords : [])
    .map(normalizeLine)
    .filter((line) => line.length > 1)

  if (!lines.length) return null

  return {
    id: value.id,
    name: value.name,
    startedAt: typeof value.startedAt === 'string' ? value.startedAt : null,
    distanceKm: numberOrNull(value.distanceKm) ?? 0,
    ascentM: numberOrNull(value.ascentM) ?? 0,
    lines,
    bbox: normalizeBbox(value.bbox, lines)
  }
}

// Обзор треков для режима «все треки в 3D»: лёгкая геометрия вместо полных
// точек, поэтому список рисуется сразу, а тяжёлые точки докачиваются по выбору.
// С userId приходят треки другого пользователя — их в 3D показывает тот же режим
export async function fetchTrackOverview(userId = null) {
  const url = userId
    ? `/api/tracks/overview?user=${encodeURIComponent(userId)}`
    : '/api/tracks/overview'
  const { tracks } = await $fetch(url)

  return (Array.isArray(tracks) ? tracks : []).map(overviewFromServer).filter(Boolean)
}

// Полная геометрия одного трека — только для выбранного трека (пролёт по линии).
// Чужой трек живёт по другому адресу — с id владельца
export async function fetchTrackSegments(trackId, userId = null) {
  const base = userId
    ? `/api/users/${encodeURIComponent(userId)}/tracks/${encodeURIComponent(trackId)}`
    : `/api/tracks/${encodeURIComponent(trackId)}`
  const { segments } = await $fetch(`${base}/points`)

  return normalizeSegments(segments)
}

// Новое название своего трека: сервер меняет только запись в индексе, GPX и метрики
// остаются прежними. Возвращаем метаданные из ответа — в них уже обрезанное имя
export async function renameTrack(trackId, name) {
  const { track } = await $fetch(`/api/tracks/${encodeURIComponent(trackId)}`, {
    method: 'PATCH',
    body: { name }
  })

  return track
}

// Удаление своего трека: адрес один и для обычной карты, и для 3D-обзора.
// Ошибку сервера отдаём исключением — сообщение для человека решает вызывающий
export async function deleteTrack(trackId) {
  await $fetch(`/api/tracks/${encodeURIComponent(trackId)}`, { method: 'DELETE' })
}

