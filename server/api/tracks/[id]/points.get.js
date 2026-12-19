import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { fail } from '../../../utils/apiResponse'
import { getSessionUser } from '../../../utils/session'
import { get as getTrack } from '../../../utils/trackStorage'
import {
  formatEditorSegments,
  formatPointsPayload,
  parseGpxPoints,
  parseGpxTrack,
  pointStepForGpx
} from '../../../utils/gpxPoints'
import { sendPayload } from '../../../utils/payloadResponse'

// Точки трека для карты: только координаты и только каждая N-я точка.
// GPX целиком отдаёт /api/tracks/:id — он же служит для скачивания.
// ?full=1 — все точки с высотой и временем для редактора: по ним считаются
// скачки, рисуются маркеры и собирается новый GPX
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const found = await getTrack(user.id, getRouterParam(event, 'id'))
  if (!found) return fail(event, 404, 'Трек не найден')

  const query = getQuery(event)

  if (query.full === '1' || query.full === 'true') {
    const segments = formatEditorSegments(parseGpxTrack(found.gpx))

    return sendPayload(event, {
      key: `points-full:${found.meta.id}`,
      text: JSON.stringify({
        segments,
        track: {
          id: found.meta.id,
          edited: found.meta.edited === true,
          hasOriginal: found.meta.hasOriginal === true,
          coverPhotoId: found.meta.coverPhotoId ?? null
        }
      }),
      contentType: 'application/json; charset=utf-8'
    })
  }

  // Точки для карты: короткий трек (нарисованный вручную) отдаём целиком, длинный
  // прореживаем — шаг берётся из настроек приложения
  const step = pointStepForGpx(found.gpx, useRuntimeConfig(event).public.trackPointStep)

  return sendPayload(event, {
    key: `points:${found.meta.id}:${step}`,
    text: formatPointsPayload(parseGpxPoints(found.gpx, step)),
    contentType: 'application/json; charset=utf-8'
  })
})

