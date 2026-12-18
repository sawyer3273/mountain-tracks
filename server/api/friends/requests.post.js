import { defineEventHandler, readBody } from 'h3'
import { fail, failFromError } from '../../utils/apiResponse'
import { profileFriendRelation, sendFriendRequest } from '../../utils/friends'
import { findUserByUsername, profileAccess } from '../../utils/profile'
import { getSessionUser } from '../../utils/session'

// Заявка в друзья по username. Скрытый профиль не раскрываем: отвечаем так же,
// как на несуществующий username. Встречная заявка подтверждается сразу
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return fail(event, 400, 'Пустой запрос')
  }

  const target = findUserByUsername(body.username)
  if (!target || !profileAccess(target, user).allowed) {
    return fail(event, 404, 'Пользователь не найден')
  }

  try {
    const result = sendFriendRequest(user, target)

    return {
      ok: true,
      ...result,
      relation: profileFriendRelation(user, target)
    }
  } catch (error) {
    return failFromError(event, error, 'Не удалось отправить заявку')
  }
})
