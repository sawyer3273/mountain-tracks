import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../../utils/apiResponse'
import { acceptFriendRequest } from '../../../../utils/friends'
import { getSessionUser } from '../../../../utils/session'

// Подтверждение входящей заявки: решает только адресат
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  try {
    return { ok: true, ...acceptFriendRequest(user, getRouterParam(event, 'id')) }
  } catch (error) {
    return failFromError(event, error, 'Не удалось принять заявку')
  }
})
