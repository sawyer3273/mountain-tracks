import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../utils/apiResponse'
import { cancelFriendRequest } from '../../../utils/friends'
import { getSessionUser } from '../../../utils/session'

// Отмена своей исходящей заявки в друзья. Чужую заявку отменить нельзя
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  try {
    return { ok: true, ...cancelFriendRequest(user, getRouterParam(event, 'id')) }
  } catch (error) {
    return failFromError(event, error, 'Не удалось отменить заявку')
  }
})
