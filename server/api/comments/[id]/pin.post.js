import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail, failFromError } from '../../../utils/apiResponse'
import { pinComment } from '../../../utils/comments'
import { getSessionUser } from '../../../utils/session'

// Закрепление комментария на цель (фото или точку). Только владелец трека;
// body.pinned === false снимает закрепление, иначе закрепляет
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  const pinned = body?.pinned !== false

  try {
    return pinComment(user, getRouterParam(event, 'id'), pinned)
  } catch (error) {
    return failFromError(event, error, 'Не удалось закрепить комментарий')
  }
})
