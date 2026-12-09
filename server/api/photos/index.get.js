import { defineEventHandler } from 'h3'
import { fail } from '../../utils/apiResponse'
import { photoPayload } from '../../utils/photos'
import { getSessionUser } from '../../utils/session'

// Фото и группы текущего пользователя: страница «Фото» и маркеры на картах.
// Чужие фото не отдаём — выборка всегда по userId из сессии
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  return photoPayload(user.id)
})
