import { defineEventHandler } from 'h3'
import { fail } from '../../utils/apiResponse'
import { buildBadgePayload } from '../../utils/badgeEngine'
import { getSessionUser } from '../../utils/session'

// Свои значки: полный ответ с прогрессом, привязкой к трекам и новыми
// ступенями для тостов
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  return buildBadgePayload(user.id, {
    includeTrackIds: true,
    includeUnseen: true
  })
})
