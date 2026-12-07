import { defineEventHandler } from 'h3'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { list as listTracks } from '../../utils/trackStorage'

// Список треков текущего пользователя (только метаданные, без GPX)
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  return { tracks: await listTracks(user.id) }
})
