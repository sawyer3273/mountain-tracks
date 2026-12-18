import { defineEventHandler, readBody } from 'h3'
import { fail, failFromError } from '../../utils/apiResponse'
import { markNotificationsRead } from '../../utils/comments'
import { getSessionUser } from '../../utils/session'

// Отметить уведомления прочитанными: body.ids — конкретные, без него — все
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)

  try {
    return markNotificationsRead(user, body?.ids ?? null)
  } catch (error) {
    return failFromError(event, error, 'Не удалось отметить уведомления')
  }
})
