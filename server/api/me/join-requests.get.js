import { defineEventHandler } from 'h3'
import { fail, failFromError } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { listIncomingRequests } from '../../utils/trackParticipants'

// Входящие заявки на участие в треках владельца: очередь «Заявки» в профиле
// и счётчик в шапке
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  try {
    return listIncomingRequests(user)
  } catch (error) {
    return failFromError(event, error, 'Не удалось загрузить заявки')
  }
})
