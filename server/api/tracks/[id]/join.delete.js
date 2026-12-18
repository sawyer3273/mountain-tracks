import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../utils/apiResponse'
import { getSessionUser } from '../../../utils/session'
import { cancelJoin } from '../../../utils/trackParticipants'

// Отмена своей заявки или выход из участников трека
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  try {
    return { ok: true, ...cancelJoin(user, getRouterParam(event, 'id')) }
  } catch (error) {
    return failFromError(event, error, 'Не удалось отменить заявку')
  }
})
