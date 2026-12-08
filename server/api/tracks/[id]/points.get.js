import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../../utils/apiResponse'
import { getSessionUser } from '../../../utils/session'
import { get as getTrack } from '../../../utils/trackStorage'
import { formatPointsPayload, parseGpxPoints, resolvePointStep } from '../../../utils/gpxPoints'
import { sendPayload } from '../../../utils/payloadResponse'

// Точки трека для карты: только координаты и только каждая N-я точка.
// GPX целиком отдаёт /api/tracks/:id — он же служит для скачивания
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const found = await getTrack(user.id, getRouterParam(event, 'id'))
  if (!found) return fail(event, 404, 'Трек не найден')

  const step = resolvePointStep(useRuntimeConfig(event).public.trackPointStep)

  return sendPayload(event, {
    key: `points:${found.meta.id}:${step}`,
    text: formatPointsPayload(parseGpxPoints(found.gpx, step)),
    contentType: 'application/json; charset=utf-8'
  })
})
