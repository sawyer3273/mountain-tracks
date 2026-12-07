import { defineEventHandler, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { verifyPassword } from '../../utils/passwords'
import { setSessionCookie, toPublicUser } from '../../utils/session'
import { findUserByUsername } from '../../utils/usersStore'

// Задержка на неудачный вход: перебор пароля становится заметно дороже
const FAILED_LOGIN_DELAY_MS = 300

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => null)

  const username = typeof body?.username === 'string' ? body.username.trim() : ''
  const password = typeof body?.password === 'string' ? body.password : ''

  if (!username || !password) {
    return fail(event, 400, 'Укажите логин и пароль')
  }

  const user = await findUserByUsername(username)
  const isValid = user ? await verifyPassword(password, user) : false

  if (!isValid) {
    await new Promise((resolve) => setTimeout(resolve, FAILED_LOGIN_DELAY_MS))

    // Не уточняем, что именно неверно: логин или пароль
    return fail(event, 401, 'Неверный логин или пароль')
  }

  setSessionCookie(event, user.id)

  return { ok: true, user: toPublicUser(user) }
})
