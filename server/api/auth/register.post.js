import { defineEventHandler, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { hashPassword } from '../../utils/passwords'
import { setSessionCookie, toPublicUser } from '../../utils/session'
import { addUser } from '../../utils/usersStore'

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/
const PASSWORD_MIN_LENGTH = 8
const PASSWORD_MAX_LENGTH = 200
const USERNAME_TAKEN = 'Такой логин уже занят'

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => null)

  const username = typeof body?.username === 'string' ? body.username.trim() : ''
  const password = typeof body?.password === 'string' ? body.password : ''

  if (!USERNAME_RE.test(username)) {
    return fail(event, 400, 'Логин: 3–32 символа, латиница, цифры, точка, дефис или подчёркивание')
  }

  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    return fail(
      event,
      400,
      `Пароль должен быть от ${PASSWORD_MIN_LENGTH} до ${PASSWORD_MAX_LENGTH} символов`
    )
  }

  // Регистрация открыта всегда: пользователей может быть много
  const { salt, hash } = await hashPassword(password)
  const user = await addUser({ username, salt, hash })

  // addUser вернёт null, если логин уже занят — в том числе параллельным запросом
  if (!user) {
    return fail(event, 409, USERNAME_TAKEN)
  }

  // Сразу входим: отдельный логин после регистрации не нужен
  setSessionCookie(event, user.id)

  return { ok: true, user: toPublicUser(user) }
})
