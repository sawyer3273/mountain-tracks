import { defineEventHandler, getRouterParam, setHeader } from 'h3'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { get as getTrack } from '../../utils/trackStorage'

// Исходный GPX-файл трека
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const found = await getTrack(user.id, getRouterParam(event, 'id'))
  if (!found) return fail(event, 404, 'Трек не найден')

  setHeader(event, 'content-type', 'application/gpx+xml; charset=utf-8')
  // Имя файла собираем из id: пользовательские строки в заголовки не попадают
  setHeader(event, 'content-disposition', `attachment; filename="${found.meta.id}.gpx"`)
  setHeader(event, 'cache-control', 'private, no-store')

  return found.gpx
})
