import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../../../utils/apiResponse'
import { toPublicUser } from '../../../../utils/session'
import { list as listTracks } from '../../../../utils/trackStorage'
import { findUserById } from '../../../../utils/db'

// Треки другого пользователя: только чтение метаданных, GPX докачивает клиент.
// Открыто без входа — просмотр треков не требует авторизации
export default defineEventHandler(async (event) => {
  const owner = await findUserById(getRouterParam(event, 'id'))
  if (!owner) return fail(event, 404, 'Пользователь не найден')

  return { user: toPublicUser(owner), tracks: await listTracks(owner.id) }
})
