import { defineEventHandler, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { EMAIL_INVALID_MESSAGE, isValidEmail, normalizeEmail } from '../../utils/email'
import { getSessionUser, toOwnUser } from '../../utils/session'
import { updateUserEmail } from '../../utils/usersStore'

const EMAIL_TAKEN = 'Этот email уже указан у другого пользователя'

// Указать или изменить email своему аккаунту: без него не работает сброс пароля
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  const email = normalizeEmail(body?.email)

  if (!isValidEmail(email)) return fail(event, 400, EMAIL_INVALID_MESSAGE)

  const result = await updateUserEmail(user.id, email)

  if (result.status === 'taken') return fail(event, 409, EMAIL_TAKEN)
  if (result.status !== 'ok') return fail(event, 404, 'Пользователь не найден')

  return { ok: true, user: toOwnUser(result.user) }
})
