import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../../../utils/apiResponse'
import { getSessionUser } from '../../../../../utils/session'
import { removeParticipant } from '../../../../../utils/trackParticipants'

// Владелец убирает участника из трека или удаляет заявку из очереди
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  try {
    return {
      ok: true,
      ...removeParticipant(user, getRouterParam(event, 'id'), getRouterParam(event, 'userId'))
    }
  } catch (error) {
    return failFromError(event, error, 'Не удалось удалить участника')
  }
})
