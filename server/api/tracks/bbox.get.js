import { defineEventHandler, getQuery, getRequestIP, setHeader } from 'h3'
import { fail, failFromError } from '../../utils/apiResponse'
import { sendPayload } from '../../utils/payloadResponse'
import { hitLimit } from '../../utils/rateLimit'
import { photosForTracks } from '../../utils/photos'
import { parseBboxQuery } from '../../utils/trackBbox'
import { tracksInBbox } from '../../utils/trackStorage'

// Треки всех пользователей в видимой области карты: лёгкая геометрия выбранного
// по масштабу уровня детализации. Отдаём только публичные треки, количество строк
// ограничено лимитом, а запросы с одного IP — счётчиком в памяти процесса
const RATE_LIMIT = 120
const RATE_WINDOW_MS = 60_000
const CACHE_CONTROL = 'public, max-age=30, stale-while-revalidate=60'

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  const rate = hitLimit(`tracks-bbox:ip:${ip}`, RATE_LIMIT, RATE_WINDOW_MS)

  if (!rate.allowed) {
    setHeader(event, 'retry-after', String(rate.retryAfterSeconds))

    return fail(event, 429, 'Слишком много запросов, попробуйте позже')
  }

  const parsed = parseBboxQuery(getQuery(event))

  if (!parsed.ok) return fail(event, 400, parsed.message)

  try {
    const { bbox, zoom, limit } = parsed
    const result = await tracksInBbox({ ...bbox, zoom, limit })
    // Фото видимых треков едут вместе с линиями: и в 2D, и в 3D на общем плане
    // видны снимки походов, а не только линии
    const photos = photosForTracks(result.tracks.map((track) => track.id))
    const payload = {
      ...result,
      photos,
      truncated: result.total > result.tracks.length
    }
    const key = [
      'bbox',
      result.lod,
      bbox.minLon,
      bbox.minLat,
      bbox.maxLon,
      bbox.maxLat,
      result.limit,
      zoom
    ].join(':')

    return sendPayload(event, {
      key,
      text: JSON.stringify(payload),
      contentType: 'application/json; charset=utf-8',
      cacheControl: CACHE_CONTROL
    })
  } catch (error) {
    return failFromError(event, error, 'Не удалось загрузить треки')
  }
})
