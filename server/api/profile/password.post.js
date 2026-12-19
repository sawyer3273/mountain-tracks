import { defineEventHandler, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { userHasPassword } from '../../utils/authIdentities'
import { updateUserPassword } from '../../utils/db'
import { hashPassword, validatePassword } from '../../utils/passwords'
import { getSessionUser, toOwnUser } from '../../utils/session'

// Первый пароль для аккаунта, созданного через VK ID или Яндекс ID. Менять
// существующий пароль этим маршрутом нельзя — для этого есть сброс по email
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  if (userHasPassword(user)) return fail(event, 400, 'Пароль уже задан')

  const body = await readBody(event).catch(() => null)
  const password = typeof body?.password === 'string' ? body.password : ''
  const passwordError = validatePassword(password)

  if (passwordError) return fail(event, 400, passwordError)

  const passwordHash = await hashPassword(password)
  const updated = updateUserPassword(user.id, passwordHash)

  if (!updated) return fail(event, 404, 'Пользователь не найден')

  return { ok: true, user: toOwnUser(updated) }
})
