import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail, failFromError } from '../../../utils/apiResponse'
import { parseGpxPoints, pointStepForGpx } from '../../../utils/gpxPoints'
import { getSessionUser } from '../../../utils/session'
import { splitTrack } from '../../../utils/trackSplit'

// Разделение своего трека на части по выбранным точкам. Первая часть заменяет
// исходный трек, остальные создаются новыми; фото перепривязываются. Точки-границы
// и метаданные частей проверяет и собирает сервер, клиент присылает только позиции
// и названия частей.
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  const points = Array.isArray(body?.points) ? body.points : []

  if (!points.length) return fail(event, 400, 'Добавьте хотя бы одну точку разделения')

  let result

  try {
    result = await splitTrack(user.id, getRouterParam(event, 'id'), {
      points,
      names: Array.isArray(body?.names) ? body.names : [],
      weightKg: user.weightKg
    })
  } catch (error) {
    return failFromError(event, error, 'Не удалось разделить трек')
  }

  const pointStep = useRuntimeConfig(event).public.trackPointStep

  return {
    ok: true,
    parts: result.parts.map(({ track, gpx }) => ({
      ...track,
      segments: parseGpxPoints(gpx, pointStepForGpx(gpx, pointStep))
    }))
  }
})
