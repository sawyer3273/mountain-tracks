import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail, failFromError } from '../../../utils/apiResponse'
import { createComment } from '../../../utils/comments'
import { getSessionUser } from '../../../utils/session'

// Новый комментарий к фото или точке трека. Пишет только вошедший, которому
// виден трек; текст очищается от разметки, лимит 10 комментариев в минуту,
// ответ на ответ превращается в ответ на корневой комментарий
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  if (!body || typeof body !== 'object') return fail(event, 400, 'Пустой запрос')

  try {
    return createComment(user, getRouterParam(event, 'id'), body)
  } catch (error) {
    return failFromError(event, error, 'Не удалось отправить комментарий')
  }
})
