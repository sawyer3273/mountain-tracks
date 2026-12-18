import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../../../utils/apiResponse'
import { get as getTrack } from '../../../../utils/trackStorage'
import { findUserById } from '../../../../utils/db'
import { getSessionUser } from '../../../../utils/session'
import { trackAccess } from '../../../../utils/trackAccess'
import { sendPayload } from '../../../../utils/payloadResponse'

// GPX-файл трека другого пользователя — только на просмотр.
// Публичный трек доступен без входа, закрытый — владельцу, админу и участнику
export default defineEventHandler(async (event) => {
  const owner = await findUserById(getRouterParam(event, 'id'))
  if (!owner) return fail(event, 404, 'Пользователь не найден')

  const found = await getTrack(owner.id, getRouterParam(event, 'trackId'))
  if (!found) return fail(event, 404, 'Трек не найден')

  const viewer = await getSessionUser(event)
  if (!trackAccess({ ...found.meta, ownerId: owner.id }, viewer).allowed) {
    return fail(event, 404, 'Трек не найден')
  }

  return sendPayload(event, {
    key: `gpx:${found.meta.id}`,
    text: found.gpx,
    contentType: 'application/gpx+xml; charset=utf-8'
  })
})
