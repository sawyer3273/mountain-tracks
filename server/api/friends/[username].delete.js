import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../utils/apiResponse'
import { removeFriend } from '../../utils/friends'
import { findUserByUsername } from '../../utils/profile'
import { getSessionUser } from '../../utils/session'

// Удаление из друзей: связь рвётся для обоих, после этого можно снова
// отправить заявку
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const target = findUserByUsername(getRouterParam(event, 'username'))
  if (!target) return fail(event, 404, 'Пользователь не найден')

  try {
    return { ok: true, ...removeFriend(user, target) }
  } catch (error) {
    return failFromError(event, error, 'Не удалось удалить из друзей')
  }
})
