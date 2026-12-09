import { defineEventHandler, getRequestIP, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { consumeResetToken, deleteUserSessions, findUserById, updateUserPassword } from '../../utils/db'
import { hashPassword, validatePassword } from '../../utils/passwords'
import { hitLimit } from '../../utils/rateLimit'
import { clearSessionCookie } from '../../utils/session'

const HOUR_MS = 60 * 60 * 1000
// Токен длинный, но перебирать его всё равно не даём: считаем попытки с одного IP
const ATTEMPTS_PER_HOUR = 10

const INVALID_TOKEN_MESSAGE = 'Ссылка для сброса недействительна или устарела. Запросите новую.'
const RATE_LIMIT_MESSAGE = 'Слишком много попыток сброса пароля. Попробуйте позже.'

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => null)

  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  const password = typeof body?.password === 'string' ? body.password : ''

  if (!token) return fail(event, 400, 'В ссылке нет токена сброса. Запросите письмо заново.')

  // Пароль проверяем теми же правилами, что и при регистрации
  const passwordError = validatePassword(password)
  if (passwordError) return fail(event, 400, passwordError)

  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'

  if (!hitLimit(`reset:ip:${ip}`, ATTEMPTS_PER_HOUR, HOUR_MS).allowed) {
    return fail(event, 429, RATE_LIMIT_MESSAGE)
  }

  // Токен одноразовый: consumeResetToken сразу удаляет запись, даже если срок истёк
  const userId = consumeResetToken(token)
  if (!userId) return fail(event, 400, INVALID_TOKEN_MESSAGE)

  const user = findUserById(userId)
  if (!user) return fail(event, 400, INVALID_TOKEN_MESSAGE)

  const passwordHash = await hashPassword(password)
  // Хеш пароля — тем же алгоритмом, что при регистрации
  updateUserPassword(user.id, passwordHash)

  // Все сессии пользователя удаляем: старые cookie перестают работать сразу,
  // даже если их успели скопировать
  deleteUserSessions(user.id)

  // Текущую cookie тоже гасим — входить нужно заново
  clearSessionCookie(event)

  return { ok: true, message: 'Пароль обновлён. Войдите с новым паролем.' }
})
