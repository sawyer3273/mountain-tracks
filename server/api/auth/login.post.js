import { defineEventHandler, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { findUserByLogin } from '../../utils/db'
import { attachPendingOAuthIdentity } from '../../utils/oauth/flow'
import { verifyPassword } from '../../utils/passwords'
import { startSession, toOwnUser } from '../../utils/session'
import { isUserBlocked } from '../../utils/userBlocks'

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

  if (isUserBlocked(user.id)) {
    return fail(event, 403, 'Аккаунт заблокирован')
  }

  // Если до входа была попытка соцсети с тем же подтверждённым email —
  // привязываем её к аккаунту после успешного входа паролем
  const linkedProvider = attachPendingOAuthIdentity(event, user)

  startSession(event, user)

  return {
    ok: true,
    user: toOwnUser(user),
    ...(linkedProvider ? { linkedProvider } : {})
  }
})
