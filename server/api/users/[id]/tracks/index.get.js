import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../../../utils/apiResponse'
import { getSessionUser, toPublicUser } from '../../../../utils/session'
import { list as listTracks } from '../../../../utils/trackStorage'
import { findUserById } from '../../../../utils/usersStore'

// Треки другого пользователя: только чтение метаданных, GPX докачивает клиент
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)
  if (!viewer) return fail(event, 401, 'Требуется вход')

  const owner = await findUserById(getRouterParam(event, 'id'))
  if (!owner) return fail(event, 404, 'Пользователь не найден')

  return { user: toPublicUser(owner), tracks: await listTracks(owner.id) }
})
