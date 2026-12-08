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

