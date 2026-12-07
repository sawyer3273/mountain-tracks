import { defineEventHandler, getRouterParam, setHeader } from 'h3'
import { fail } from '../../../../utils/apiResponse'
import { getSessionUser } from '../../../../utils/session'
import { get as getTrack } from '../../../../utils/trackStorage'
import { findUserById } from '../../../../utils/usersStore'

// GPX-файл трека другого пользователя — только на просмотр
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)
  if (!viewer) return fail(event, 401, 'Требуется вход')

  const owner = await findUserById(getRouterParam(event, 'id'))
  if (!owner) return fail(event, 404, 'Пользователь не найден')

  const found = await getTrack(owner.id, getRouterParam(event, 'trackId'))
  if (!found) return fail(event, 404, 'Трек не найден')

  setHeader(event, 'content-type', 'application/gpx+xml; charset=utf-8')
  setHeader(event, 'cache-control', 'private, no-store')

  return found.gpx
})
