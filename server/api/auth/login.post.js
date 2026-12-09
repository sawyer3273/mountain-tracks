import { defineEventHandler, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { findUserByLogin } from '../../utils/db'
import { verifyPassword } from '../../utils/passwords'
import { startSession, toOwnUser } from '../../utils/session'

// Задержка на неудачный вход: перебор пароля становится заметно дороже
const FAILED_LOGIN_DELAY_MS = 300

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => null)

  const username = typeof body?.username === 'string' ? body.username.trim() : ''
  const password = typeof body?.password === 'string' ? body.password : ''

  if (!username || !password) {
    return fail(event, 400, 'Укажите логин и пароль')
  }

  const user = findUserByLogin(username)
  const isValid = user ? await verifyPassword(password, user.passwordHash) : false

  if (!isValid) {
    await new Promise((resolve) => setTimeout(resolve, FAILED_LOGIN_DELAY_MS))

    // Не уточняем, что именно неверно: логин или пароль
    return fail(event, 401, 'Неверный логин или пароль')
  }

  startSession(event, user)

  return { ok: true, user: toOwnUser(user) }
})
