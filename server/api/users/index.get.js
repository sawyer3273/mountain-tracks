import { defineEventHandler } from 'h3'
import { fail } from '../../utils/apiResponse'
import { getSessionUser, toPublicUser } from '../../utils/session'
import { countTracks } from '../../utils/trackStorage'
import { readUsers } from '../../utils/usersStore'

// Список пользователей для блока справа от карты: имя и число треков.
// Соль и хеш пароля наружу не отдаём — только безопасные поля
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)
  if (!viewer) return fail(event, 401, 'Требуется вход')

  const users = await readUsers()

  const list = await Promise.all(
    users.map(async (user) => {
      let tracksCount = 0

      // Битый id в файле пользователей не должен ломать весь список
      try {
        tracksCount = await countTracks(user.id)
      } catch {
        tracksCount = 0
      }

      return { ...toPublicUser(user), tracksCount }
    })
  )

  return { users: list.sort((a, b) => a.username.localeCompare(b.username, 'ru')) }
})
