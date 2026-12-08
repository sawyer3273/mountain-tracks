import { defineEventHandler, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { EMAIL_INVALID_MESSAGE, isValidEmail, normalizeEmail } from '../../utils/email'
import { hashPassword, validatePassword } from '../../utils/passwords'
import { setSessionCookie, toOwnUser } from '../../utils/session'
import { addUser } from '../../utils/usersStore'

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/
const USERNAME_TAKEN = 'Такой логин уже занят'
const EMAIL_TAKEN = 'Этот email уже указан у другого пользователя'

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => null)

  const username = typeof body?.username === 'string' ? body.username.trim() : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  // Email при регистрации необязателен, но без него не работает сброс пароля
  const email = normalizeEmail(body?.email)

  if (!USERNAME_RE.test(username)) {
    return fail(event, 400, 'Логин: 3–32 символа, латиница, цифры, точка, дефис или подчёркивание')
  }

  const passwordError = validatePassword(password)
  if (passwordError) return fail(event, 400, passwordError)

  if (email && !isValidEmail(email)) return fail(event, 400, EMAIL_INVALID_MESSAGE)

  // Регистрация открыта всегда: пользователей может быть много
  const { salt, hash } = await hashPassword(password)
  const result = await addUser({ username, email, salt, hash })

  // Занятость логина и email проверяется под блокировкой — гонки двух регистраций не пройдут
  if (result.conflict === 'username') return fail(event, 409, USERNAME_TAKEN)
  if (result.conflict === 'email') return fail(event, 409, EMAIL_TAKEN)

  const user = result.user

  // Сразу входим: отдельный логин после регистрации не нужен
  setSessionCookie(event, user)

  return { ok: true, user: toOwnUser(user) }
})
