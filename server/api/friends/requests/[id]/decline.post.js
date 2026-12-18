import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../../utils/apiResponse'
import { declineFriendRequest } from '../../../../utils/friends'
import { getSessionUser } from '../../../../utils/session'

// Отказ по входящей заявке: строка остаётся с датой решения, повтор отправитель
// сможет попробовать через 30 дней
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  try {
    return { ok: true, ...declineFriendRequest(user, getRouterParam(event, 'id')) }
  } catch (error) {
    return failFromError(event, error, 'Не удалось отклонить заявку')
  }
})
