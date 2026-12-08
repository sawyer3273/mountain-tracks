import { defineEventHandler, getRouterParam, setHeader } from 'h3'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { get as getTrack } from '../../utils/trackStorage'
import { sendPayload } from '../../utils/payloadResponse'

// Исходный GPX-файл трека
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const found = await getTrack(user.id, getRouterParam(event, 'id'))
  if (!found) return fail(event, 404, 'Трек не найден')

  // Имя файла собираем из id: пользовательские строки в заголовки не попадают
  setHeader(event, 'content-disposition', `attachment; filename="${found.meta.id}.gpx"`)

  return sendPayload(event, {
    key: `gpx:${found.meta.id}`,
    text: found.gpx,
    contentType: 'application/gpx+xml; charset=utf-8'
  })
})
