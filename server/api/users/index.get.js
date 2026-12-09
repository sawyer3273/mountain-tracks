import { defineEventHandler } from 'h3'
import { fail } from '../../utils/apiResponse'
import { listUsersWithTrackCounts } from '../../utils/db'
import { getSessionUser, toPublicUser } from '../../utils/session'

// Список пользователей для блока справа от карты: имя и число треков.
// Число треков считает база (join + count), GPX-файлы читать не нужно.
// Хеш пароля и email наружу не отдаём — только безопасные поля
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)
  if (!viewer) return fail(event, 401, 'Требуется вход')

  const rows = listUsersWithTrackCounts()

  const list = rows.map(({ user, tracksCount }) => ({
    ...toPublicUser(user),
    tracksCount: Number(tracksCount) || 0
  }))

  return { users: list.sort((a, b) => a.username.localeCompare(b.username, 'ru')) }
})
