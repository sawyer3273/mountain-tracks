import { defineEventHandler } from 'h3'
import { listUsersWithTrackCounts } from '../../utils/db'
import { toPublicUser } from '../../utils/session'
import { publicRankKey, rankKeysForUsers } from '../../utils/userRanks'

// Список пользователей для блока справа от карты: имя и число треков.
// Число треков считает база (join + count), GPX-файлы читать не нужно.
// Участие тоже считается: по клику на имя загрузятся и чужие треки, куда
// человека добавили участником, поэтому счётчик должен совпадать со списком.
// Список открыт и без входа: гостю он нужен, чтобы выбрать, чьи треки смотреть.
// Хеш пароля и email наружу не отдаём — только безопасные поля
export default defineEventHandler(() => {
  const rows = listUsersWithTrackCounts({ includeShared: true })
  const rankKeys = rankKeysForUsers(rows.map(({ user }) => user.id))

  const list = rows.map(({ user, tracksCount }) => ({
    ...toPublicUser(user),
    tracksCount: Number(tracksCount) || 0,
    rankKey: publicRankKey(user, rankKeys.get(user.id))
  }))

  return { users: list.sort((a, b) => a.username.localeCompare(b.username, 'ru')) }
})
