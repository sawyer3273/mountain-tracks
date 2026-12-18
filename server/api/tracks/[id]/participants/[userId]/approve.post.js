import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../../../utils/apiResponse'
import { getSessionUser } from '../../../../../utils/session'
import { decideRequest } from '../../../../../utils/trackParticipants'

// Владелец подтверждает заявку на участие в своём треке
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  try {
    return {
      ok: true,
      ...decideRequest(
        user,
        getRouterParam(event, 'id'),
        getRouterParam(event, 'userId'),
        'approve'
      )
    }
  } catch (error) {
    return failFromError(event, error, 'Не удалось подтвердить заявку')
  }
})
