import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail, failFromError } from '../../../utils/apiResponse'
import { getSessionUser } from '../../../utils/session'
import { parseGpxPoints, pointStepForGpx } from '../../../utils/gpxPoints'
import { normalizeEditorSegments } from '../../../utils/trackEdit'
import { updatePoints } from '../../../utils/trackStorage'
import { refreshPhotosForTrack } from '../../../utils/photoLinking'

// Сохранение точек, отредактированных на карте (только владелец трека).
// Точки приходят сегментами [[[lon, lat, ele, time], ...], ...]; сервер сам
// проверяет их, пересобирает GPX, пересчитывает метрики, bbox и упрощённую линию,
// а оригинал GPX сохраняет для «вернуть исходный трек».
// Ответ — метаданные трека и прореженные точки для карты, чтобы клиенту не
// приходилось запрашивать трек заново
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)

  let segments

  try {
    segments = normalizeEditorSegments(body?.segments)
  } catch (error) {
    return failFromError(event, error, 'Некорректные точки трека')
  }

  let result

  try {
    result = await updatePoints(user.id, getRouterParam(event, 'id'), segments)
  } catch (error) {
    return failFromError(event, error, 'Не удалось сохранить трек')
  }

  // Геометрия изменилась: фото, оставшиеся в стороне от новой линии, отвязываем
  // и прогоняем через обычную привязку, а те, что оказались рядом, привязываем.
  // Ошибка привязки не должна отменять уже сохранённые точки
  let photos = { detached: 0, attached: 0 }

  try {
    photos = await refreshPhotosForTrack(user.id, result.meta.id)
  } catch (error) {
    console.error('[tracks] Не удалось обновить привязку фото после правки', error)
  }

  // То же правило, что и у /points: нарисованный вручную (короткий) трек отдаём целиком
  const step = pointStepForGpx(result.gpx, useRuntimeConfig(event).public.trackPointStep)

  return {
    ok: true,
    track: result.meta,
    photos,
    segments: parseGpxPoints(result.gpx, step)
  }
})
