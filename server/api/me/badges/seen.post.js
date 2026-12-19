import { defineEventHandler } from 'h3'
import { fail } from '../../../utils/apiResponse'
import { markBadgesSeen } from '../../../utils/badgeEngine'
import { getSessionUser } from '../../../utils/session'

// Пользователь увидел новые значки (закрыл тосты или открыл /badges):
// время берём серверное, чтобы клиент не мог сдвинуть границу непрочитанных
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  return markBadgesSeen(user.id)
})
