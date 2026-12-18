import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../utils/apiResponse'
import { deleteComment } from '../../utils/comments'
import { getSessionUser } from '../../utils/session'

// Мягкое удаление комментария: автор, владелец трека или админ. Если у корня
// есть живые ответы, он останется заглушкой «Комментарий удалён»
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  try {
    return deleteComment(user, getRouterParam(event, 'id'))
  } catch (error) {
    return failFromError(event, error, 'Не удалось удалить комментарий')
  }
})
