import { defineEventHandler, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { hashPassword } from '../../utils/passwords'
import { setSessionCookie, toPublicUser } from '../../utils/session'
import { addFirstUser, countUsers } from '../../utils/usersStore'

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/
const PASSWORD_MIN_LENGTH = 8
const PASSWORD_MAX_LENGTH = 200
const REGISTRATION_CLOSED = 'Регистрация закрыта: пользователь уже создан'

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

  // Регистрация разрешена, только пока в базе нет ни одного пользователя
  if ((await countUsers()) > 0) {
    return fail(event, 403, REGISTRATION_CLOSED)
  }

  const { salt, hash } = await hashPassword(password)
  const user = await addFirstUser({ username, salt, hash })

  // addFirstUser вернёт null, если параллельный запрос успел создать пользователя первым
  if (!user) {
    return fail(event, 403, REGISTRATION_CLOSED)
  }

  // Сразу входим: отдельный логин после регистрации не нужен
  setSessionCookie(event, user.id)

  return { ok: true, user: toPublicUser(user) }
})
