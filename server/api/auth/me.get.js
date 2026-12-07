import { defineEventHandler } from 'h3'
import { getSessionUser, toPublicUser } from '../../utils/session'

// Отвечаем 200 с user: null, когда сессии нет: странице входа не нужно ловить ошибку,
// чтобы просто узнать «я не авторизован»
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)

  return { user: toPublicUser(user) }
})
