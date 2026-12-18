import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../utils/apiResponse'
import { getSessionUser } from '../../../utils/session'
import { joinTrack } from '../../../utils/trackParticipants'

// Заявка на участие в чужом треке: попадает в очередь владельца до подтверждения
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  try {
    return { ok: true, ...joinTrack(user, getRouterParam(event, 'id')) }
  } catch (error) {
    return failFromError(event, error, 'Не удалось подать заявку')
  }
})
