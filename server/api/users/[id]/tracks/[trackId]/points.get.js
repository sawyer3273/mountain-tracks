import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../../../../utils/apiResponse'
import { getSessionUser } from '../../../../../utils/session'
import { get as getTrack } from '../../../../../utils/trackStorage'
import { findUserById } from '../../../../../utils/usersStore'
import { formatPointsPayload, parseGpxPoints, resolvePointStep } from '../../../../../utils/gpxPoints'
import { sendPayload } from '../../../../../utils/payloadResponse'

// Точки трека другого пользователя для карты — только на просмотр
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)
  if (!viewer) return fail(event, 401, 'Требуется вход')

  const owner = await findUserById(getRouterParam(event, 'id'))
  if (!owner) return fail(event, 404, 'Пользователь не найден')

  const found = await getTrack(owner.id, getRouterParam(event, 'trackId'))
  if (!found) return fail(event, 404, 'Трек не найден')

  const step = resolvePointStep(useRuntimeConfig(event).public.trackPointStep)

  return sendPayload(event, {
    key: `points:${found.meta.id}:${step}`,
    text: formatPointsPayload(parseGpxPoints(found.gpx, step)),
    contentType: 'application/json; charset=utf-8'
  })
})
