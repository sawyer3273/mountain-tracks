import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail, failFromError } from '../../utils/apiResponse'
import { updateComment } from '../../utils/comments'
import { getSessionUser } from '../../utils/session'

// Правка своего комментария: только автор и только 15 минут с публикации,
// после в ответе вернётся 403. Текст проходит ту же очистку, что и при создании
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  if (!body || typeof body !== 'object') return fail(event, 400, 'Пустой запрос')

  try {
    return updateComment(user, getRouterParam(event, 'id'), body)
  } catch (error) {
    return failFromError(event, error, 'Не удалось сохранить комментарий')
  }
})
