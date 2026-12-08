import { parseGpx } from '~/utils/gpx'
import { decimateSegments, DEFAULT_TRACK_POINT_STEP } from '~/utils/trackPoints'

// Общая загрузка треков на клиенте: свои треки и треки других пользователей
// приходят одинаково — метаданные списком плюс исходный GPX на каждый трек.

// Сколько GPX-файлов тянем одновременно: треки бывают по несколько мегабайт
export const LOAD_CONCURRENCY = 3

export function isUnauthorized(error) {
  return (error?.status ?? error?.statusCode) === 401
}

// Серверные ошибки отдаём как { ok: false, message } — текст уже на русском
export function toMessage(error, fallback) {
  const message = error?.data?.message

  return typeof message === 'string' && message ? message : fallback
}

// Метаданные с сервера + разобранный GPX: карте и тепловому слою нужны именно сегменты.
// pointStep прореживает сегменты для отрисовки — длина и набор высоты считаются
// по всем точкам трека, поэтому цифры в списке не меняются
export async function hydrateTrack(meta, gpxUrl, pointStep = DEFAULT_TRACK_POINT_STEP) {
  try {
    const gpx = await $fetch(gpxUrl, { responseType: 'text' })
    const { segments, distanceKm, ascentM } = parseGpx(gpx)

    return {
      id: meta.id,
      name: meta.name,
      createdAt: meta.createdAt,
      distanceKm,
      ascentM,
      segments: decimateSegments(segments, pointStep)
    }
  } catch {
    // Файл мог не сохраниться или не разобраться: трек остаётся в списке, но без линии
    return {
      id: meta.id,
      name: meta.name,
      createdAt: meta.createdAt,
      distanceKm: Number(meta.lengthKm) || 0,
      ascentM: Number(meta.ascentM) || 0,
      segments: []
    }
  }
}

// Список метаданных + GPX небольшими пачками, чтобы не забивать разом сеть и память
export async function fetchTracks(listUrl, gpxUrlFor, pointStep = DEFAULT_TRACK_POINT_STEP) {
  const { tracks: metas } = await $fetch(listUrl)
  const list = Array.isArray(metas) ? metas : []
  const hydrated = new Array(list.length)
  let cursor = 0

  async function worker() {
    while (cursor < list.length) {
      const index = cursor++
      hydrated[index] = await hydrateTrack(list[index], gpxUrlFor(list[index]), pointStep)
    }
  }

  await Promise.all(Array.from({ length: Math.min(LOAD_CONCURRENCY, list.length) }, worker))

  return hydrated
}
