import { defineEventHandler } from 'h3'
import { fail, failFromError } from '../../utils/apiResponse'
import { listNotifications } from '../../utils/comments'
import { getSessionUser } from '../../utils/session'

// Уведомления текущего пользователя: список последних и число непрочитанных.
// Письма и push не отправляются — только запись в базе и счётчик в шапке
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  try {
    return listNotifications(user)
  } catch (error) {
    return failFromError(event, error, 'Не удалось загрузить уведомления')
  }
})
