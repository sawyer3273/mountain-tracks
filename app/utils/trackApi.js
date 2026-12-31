// Общая загрузка треков на клиенте: свои треки и треки других пользователей
// приходят одинаково — метаданные списком плюс готовые точки для карты.
// Точки отдаёт сервер (/points) и он же их прореживает, поэтому GPX в браузер
// не скачивается и не разбирается: карта сразу получает сегменты.
import { isTrackDateSource } from '#shared/utils/trackDate'
import { normalizeParticipantStatus } from '#shared/utils/trackParticipants'
import { normalizeDifficultyTrackFields } from '#shared/utils/trackDifficulty'
import { normalizeSummits } from '#shared/utils/summits'
import { normalizeTrackVisibility } from '#shared/utils/trackVisibility'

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
  const distanceKm = numberOrNull(meta.distanceKm ?? meta.lengthKm) ?? 0
  const ascentM = numberOrNull(meta.ascentM) ?? 0

  return {
    id: meta.id,
    name: meta.name,
    slug: typeof meta.slug === 'string' && meta.slug ? meta.slug : null,
    createdAt: meta.createdAt,
    startedAt: typeof meta.startedAt === 'string' ? meta.startedAt : null,
    dateSource: isTrackDateSource(meta.dateSource) ? meta.dateSource : null,
    distanceKm,
    ascentM,
    ...normalizeDifficultyTrackFields({ ...meta, distanceKm, ascentM }),
    difficultyBreakdown: meta.difficultyBreakdown ?? null,
    movingTimeMin: numberOrNull(meta.movingTimeMin),
    kcal: numberOrNull(meta.kcal),
    kcalActive: numberOrNull(meta.kcalActive),
    timeEstimated: meta.timeEstimated === true,
    // Трек уже правили в редакторе, и сохранён ли оригинал GPX для возврата к нему
    edited: meta.edited === true,
    hasOriginal: meta.hasOriginal === true,
    // Главное фото обложки: null — автоматически (первое фото трека)
    coverPhotoId: typeof meta.coverPhotoId === 'string' && meta.coverPhotoId ? meta.coverPhotoId : null,
    // Чужой трек приходит участнику с владельцем: по нему берутся точки,
    // скачивание и открытие на карте. У своих треков этих полей нет
    ownerId: typeof meta.ownerId === 'string' ? meta.ownerId : '',
    ownerName: typeof meta.ownerName === 'string' ? meta.ownerName : '',
    ownerUsername: typeof meta.ownerUsername === 'string' ? meta.ownerUsername : '',
    ownerProfileHidden: meta.ownerProfileHidden === true,
    // pending — заявка ещё не подтверждена владельцем, approved — участник
    participationStatus: normalizeParticipantStatus(meta.participationStatus),
    // public — трек можно встраивать и подать на него заявку; private и hidden —
    // заявку подать нельзя, поэтому список прячет у них кнопку «Я там был»
    visibility: normalizeTrackVisibility(meta.visibility),
    // Вершины рядом с треком: сервер шлёт их вместе со списком и обзором
    summits: normalizeSummits(meta.summits),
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
    ownerName: typeof meta?.ownerName === 'string' ? meta.ownerName : '',
    ownerUsername: typeof meta?.ownerUsername === 'string' ? meta.ownerUsername : '',
    ownerProfileHidden: meta?.ownerProfileHidden === true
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
// Треки без линии (файл потерялся) на карту не попадают.
// ownerId — владелец строки: по нему скачивание чужого трека берёт открытый адрес
function overviewFromServer(value, ownerId = '') {
  if (value === null || typeof value !== 'object') return null
  if (typeof value.id !== 'string' || typeof value.name !== 'string') return null

  const lines = (Array.isArray(value.coords) ? value.coords : [])
    .map(normalizeLine)
    .filter((line) => line.length > 1)

  if (!lines.length) return null

  // Владелец строки: у треков участия сервер присылает его сам, у треков
  // выбранного пользователя владелец известен из запроса
  const rowOwnerId = typeof value.ownerId === 'string' && value.ownerId ? value.ownerId : ownerId

  const distanceKm = numberOrNull(value.distanceKm) ?? 0
  const ascentM = numberOrNull(value.ascentM) ?? 0
  const result = {
    id: value.id,
    name: value.name,
    ownerId: rowOwnerId || null,
    ownerName: typeof value.ownerName === 'string' ? value.ownerName : '',
    participationStatus: normalizeParticipantStatus(value.participationStatus),
    visibility: normalizeTrackVisibility(value.visibility),
    startedAt: typeof value.startedAt === 'string' ? value.startedAt : null,
    distanceKm,
    ascentM,
    ...normalizeDifficultyTrackFields({ ...value, distanceKm, ascentM }),
    difficultyBreakdown: value.difficultyBreakdown ?? null,
    summits: normalizeSummits(value.summits),
    lines,
    bbox: normalizeBbox(value.bbox, lines)
  }

  if (typeof value.slug === 'string' && value.slug) result.slug = value.slug
  if (typeof value.ownerUsername === 'string' && value.ownerUsername) {
    result.ownerUsername = value.ownerUsername
  }
  if (value.ownerProfileHidden === true) result.ownerProfileHidden = true

  return result
}

// Обзор треков для режима «все треки в 3D»: лёгкая геометрия вместо полных
// точек, поэтому список рисуется сразу, а тяжёлые точки докачиваются по выбору.
// С userId приходят треки другого пользователя — их в 3D показывает тот же режим
export async function fetchTrackOverview(userId = null) {
  const url = userId
    ? `/api/tracks/overview?user=${encodeURIComponent(userId)}`
    : '/api/tracks/overview'
  const { tracks } = await $fetch(url)

  return (Array.isArray(tracks) ? tracks : [])
    .map((value) => overviewFromServer(value, userId ?? ''))
    .filter(Boolean)
}

// Владелец трека по его id: ссылка на трек владельца не несёт, поэтому гостю и
// вошедшему под другим аккаунтом его сначала спрашивают у сервера, а дальше треки
// приходят по открытому ?user=<id>. null — трек не найден или ответ не разобрался
export async function fetchTrackOwner(trackId) {
  if (typeof trackId !== 'string' || !trackId) return null

  try {
    const { user } = await $fetch(`/api/tracks/${encodeURIComponent(trackId)}/owner`)

    return typeof user?.id === 'string' && user.id ? user : null
  } catch {
    return null
  }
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

// Главное фото обложки своего трека: null — обложка автоматически (первое фото)
export async function updateTrackCover(trackId, coverPhotoId) {
  const { track } = await $fetch(`/api/tracks/${encodeURIComponent(trackId)}`, {
    method: 'PATCH',
    body: { coverPhotoId: coverPhotoId || null }
  })

  return track
}

// Удаление своего трека: адрес один и для обычной карты, и для 3D-обзора.
// Ошибку сервера отдаём исключением — сообщение для человека решает вызывающий
export async function deleteTrack(trackId) {
  await $fetch(`/api/tracks/${encodeURIComponent(trackId)}`, { method: 'DELETE' })
}

// Имя файла для скачивания: сервер в заголовке пишет только id, а человеку нужен
// трек по названию. Запрещённые в файловых системах символы заменяем пробелом,
// пустое название сохраняется как «трек.gpx»
function gpxFileName(name) {
  const safe = String(name ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)

  return `${safe || 'трек'}.gpx`
}

// Скачивание трека: свой идёт по сессии через `GET /api/tracks/:id`, чужой — открытым
// `GET /api/users/:id/tracks/:trackId` (владельца строка несёт в ownerId). Оба отдают
// текущую версию GPX целиком, с правками редактора, если они были. Файл забираем блобом
// и сохраняем из браузера — так имя файла задаём сами, а не берём id из заголовка
// сервера. Работает только в браузере
export async function downloadTrackGpx(track) {
  const id = encodeURIComponent(track?.id)
  const ownerId = typeof track?.ownerId === 'string' ? track.ownerId : ''
  const apiUrl = ownerId
    ? `/api/users/${encodeURIComponent(ownerId)}/tracks/${id}`
    : `/api/tracks/${id}`
  const blob = await $fetch(apiUrl, { responseType: 'blob' })

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = gpxFileName(track?.name)
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()

  // Ссылку освобождаем не сразу: браузер ещё читает файл из блоба
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

// --- Редактор трека ---------------------------------------------------------
// Полные точки для редактора приходят сегментами [[ [lon, lat, ele, time], ... ]].
// Высота и время могут быть null: в GPX их могло не быть. Формат совпадает с тем,
// что сервер ждёт при сохранении, поэтому точки правятся и отправляются как есть

function editorPoint(value) {
  if (!Array.isArray(value)) return null

  const lon = Number(value[0])
  const lat = Number(value[1])

  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null

  const elevation = Number(value[2])
  const time = Number(value[3])

  return [
    lon,
    lat,
    value[2] === null || value[2] === undefined || !Number.isFinite(elevation) ? null : elevation,
    value[3] === null || value[3] === undefined || !Number.isFinite(time) ? null : time
  ]
}

// Ответ сервера проверяем ещё раз: битая точка в редакторе — это ошибка на карте
export function normalizeEditorSegments(value) {
  if (!Array.isArray(value)) return []

  return value
    .map((segment) =>
      Array.isArray(segment) ? segment.map(editorPoint).filter(Boolean) : []
    )
    .filter((segment) => segment.length > 0)
}

// «Есть исходная версия», «трек уже правили» и выбранная обложка нужны
// редактору трека
function editorTrack(value, trackId) {
  return {
    id: typeof value?.id === 'string' ? value.id : trackId,
    edited: value?.edited === true,
    hasOriginal: value?.hasOriginal === true,
    coverPhotoId: typeof value?.coverPhotoId === 'string' ? value.coverPhotoId : null
  }
}

// Полные точки трека с высотой и временем — только для своего трека (редактор)
export async function fetchTrackFullPoints(trackId) {
  const data = await $fetch(`/api/tracks/${encodeURIComponent(trackId)}/points`, {
    query: { full: 1 }
  })

  return {
    segments: normalizeEditorSegments(data?.segments),
    track: editorTrack(data?.track, trackId)
  }
}

// Общий разбор ответа сохранения и возврата оригинала: метаданные, прореженные
// точки для карты и счётчики перепривязанных фото
function editorSaveResult(data, trackId) {
  return {
    meta: data?.track ?? null,
    segments: normalizeSegments(data?.segments),
    photos: {
      detached: Number(data?.photos?.detached) || 0,
      attached: Number(data?.photos?.attached) || 0
    },
    track: editorTrack(data?.track, trackId)
  }
}

// Сохранение точек, отредактированных на карте: сервер пересобирает GPX,
// пересчитывает метрики и возвращает точки, уже прореженные для карты
export async function saveTrackPoints(trackId, segments) {
  const data = await $fetch(`/api/tracks/${encodeURIComponent(trackId)}/points`, {
    method: 'PUT',
    body: { segments }
  })

  return editorSaveResult(data, trackId)
}

// Возврат к сохранённому оригиналу GPX: правки отменяются, метрики пересчитываются
export async function restoreTrackPoints(trackId) {
  const data = await $fetch(`/api/tracks/${encodeURIComponent(trackId)}/points/restore`, {
    method: 'POST'
  })

  return editorSaveResult(data, trackId)
}

// «Добавить обратный путь» (только админ): вторая половина трека повторяет первую
// в обратном порядке. Сервер пересчитывает метрики, геометрию и сложность
export async function appendTrackReverse(trackId) {
  return $fetch(`/api/admin/tracks/${encodeURIComponent(trackId)}/append-reverse`, {
    method: 'POST'
  })
}

// «Убрать обратный путь» (только админ): GPX возвращается из сохранённой копии
export async function removeTrackReverse(trackId) {
  return $fetch(`/api/admin/tracks/${encodeURIComponent(trackId)}/append-reverse`, {
    method: 'DELETE'
  })
}

// Новый трек, нарисованный вручную в редакторе: точек из GPX здесь нет, поэтому
// сервер собирает файл сам по присланным точкам и возвращает метаданные с готовым id.
// Ответ разбирается так же, как сохранение правок: точки уже прорежены для карты
export async function createTrackFromPoints({ name, startedAt = null, segments }) {
  const data = await $fetch('/api/tracks/manual', {
    method: 'POST',
    body: { name, startedAt, segments }
  })

  return editorSaveResult(data, data?.track?.id)
}

// Разделение своего трека на части: сервер заменяет исходный трек первой частью,
// остальные создаёт новыми и перепривязывает фото. Возвращает все части по порядку
export async function splitTrack(trackId, { points, names = [] } = {}) {
  const data = await $fetch(`/api/tracks/${encodeURIComponent(trackId)}/split`, {
    method: 'POST',
    body: { points, names }
  })

  return { parts: Array.isArray(data?.parts) ? data.parts : [] }
}

