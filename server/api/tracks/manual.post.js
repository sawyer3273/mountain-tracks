import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { profileWeightKg } from '#shared/utils/profile'
import { DATE_SOURCE_MANUAL, discoverStartDate, trackDateIso } from '#shared/utils/trackDate'
import { fail, failFromError } from '../../utils/apiResponse'
import { formatGpxFromTrackSegments, parseGpxPoints, pointStepForGpx } from '../../utils/gpxPoints'
import { attachPhotosToTrack } from '../../utils/photoLinking'
import { getSessionUser } from '../../utils/session'
import { normalizeEditorSegments } from '../../utils/trackEdit'
import { computeTrackMetrics } from '../../utils/trackMetrics'
import { save } from '../../utils/trackStorage'

const BAD_DATE_MESSAGE = 'Некорректная дата похода: не раньше 2000 года и не позже завтрашнего дня'

// Дата похода нарисованного вручную трека: времени точек в нём нет, и discoverStartDate
// вернул бы дату загрузки. Поэтому дата из формы главнее, а без неё — дата загрузки
function resolveDate(gpx, value) {
  if (value === undefined || value === null || value === '') return discoverStartDate(gpx)

  const startedAt = trackDateIso(value)
  if (!startedAt) return null

  return { startedAt, dateSource: DATE_SOURCE_MANUAL }
}

// Трек, нарисованный вручную в редакторе (только для своего аккаунта).
// Клиент присылает точки сегментами [[[lon, lat, ele, time], ...], ...] и название:
// GPX, метрики, bbox и упрощённую линию собирает сервер — ровно как при сохранении
// правок существующего трека (server/api/tracks/[id]/points.put.js).
// Ответ — метаданные нового трека и точки, уже прореженные для карты, чтобы клиенту
// не приходилось запрашивать трек заново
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

  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  const gpx = formatGpxFromTrackSegments(segments, name)
  const date = resolveDate(gpx, body?.startedAt)

  if (!date) return fail(event, 400, BAD_DATE_MESSAGE)

  let track

  try {
    track = await save(user.id, {
      name,
      gpx,
      // Длину, набор высоты, время в движении и калории считает сервер по GPX
      metrics: computeTrackMetrics(gpx, profileWeightKg(user.weightKg)),
      date,
      // Нарисованный вручную трек вершины не пересчитывает: линия из пары
      // кликов ещё не значит, что гора пройдена рядом (см. trackStorage.save)
      recalculateSummits: false
    })
  } catch (error) {
    return failFromError(event, error, 'Не удалось сохранить трек')
  }

  // Фото, загруженные раньше трека и лежащие рядом с его линией, привязываем к
  // новому треку: сбой привязки не должен отменять создание
  try {
    await attachPhotosToTrack(user.id, track.id)
  } catch (error) {
    console.error(
      '[photos] Не удалось привязать фото к новому треку:',
      error instanceof Error ? error.message : String(error)
    )
  }

  // Трек нарисован кликами: точек мало, отдаём их все — карта нарисует ровно то,
  // что видел редактор (прореживание включается только на плотных треках)
  const step = pointStepForGpx(gpx, useRuntimeConfig(event).public.trackPointStep)

  setResponseStatus(event, 201)

  return { ok: true, track, segments: parseGpxPoints(gpx, step) }
})
