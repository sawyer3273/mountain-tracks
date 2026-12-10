import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../../utils/apiResponse'
import { getSessionUser } from '../../../../utils/session'
import { parseGpxPoints, resolvePointStep } from '../../../../utils/gpxPoints'
import { restoreOriginalPoints } from '../../../../utils/trackStorage'
import { refreshPhotosForTrack } from '../../../../utils/photoLinking'

// «Вернуть исходный трек»: точки заменяются оригиналом GPX, сохранённым при первой
// правке. Метрики и геометрия обзора пересчитываются, фото перепривязываются.
// Ответ — как у сохранения правки: метаданные и точки для карты
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  let result

  try {
    result = await restoreOriginalPoints(user.id, getRouterParam(event, 'id'))
  } catch (error) {
    return failFromError(event, error, 'Не удалось вернуть исходный трек')
  }

  let photos = { detached: 0, attached: 0 }

  try {
    photos = await refreshPhotosForTrack(user.id, result.meta.id)
  } catch (error) {
    console.error('[tracks] Не удалось обновить привязку фото после возврата оригинала', error)
  }

  const step = resolvePointStep(useRuntimeConfig(event).public.trackPointStep)

  return {
    ok: true,
    track: result.meta,
    photos,
    segments: parseGpxPoints(result.gpx, step)
  }
})
