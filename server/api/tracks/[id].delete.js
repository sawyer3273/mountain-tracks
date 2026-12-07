import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { remove as removeTrack } from '../../utils/trackStorage'

// Удаление своего трека: чистим и GPX-файл, и запись в индексе
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const removed = await removeTrack(user.id, getRouterParam(event, 'id'))
  if (!removed) return fail(event, 404, 'Трек не найден')

  return { ok: true }
})
