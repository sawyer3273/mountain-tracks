import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail, failFromError } from '../../../utils/apiResponse'
import { reportComment } from '../../../utils/comments'
import { getSessionUser } from '../../../utils/session'

// Жалоба на комментарий: одна строка на человека и комментарий, повторная
// отправка не ошибка. Причина из body.reason необязательна
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)

  try {
    return reportComment(user, getRouterParam(event, 'id'), body ?? {})
  } catch (error) {
    return failFromError(event, error, 'Не удалось отправить жалобу')
  }
})
