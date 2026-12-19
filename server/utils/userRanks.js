import { inArray } from 'drizzle-orm'
import { badgeRankForPoints, badgeTierPoints } from '#shared/utils/badges'
import { normalizeProfileVisibility } from '#shared/utils/publicProfile'
import { db, userBadges } from './db.ts'

// Ранг для карточек пользователей (список на карте, комментарии, друзья,
// попутчики): считаем сумму очков по уже начисленным ступеням. Отдельный лёгкий
// запрос по user_badges дешевле полного пересчёта значков и не читает GPX.
// Возвращаем ключ ранга, цвет рамки клиент берёт из shared/utils/badges.js

function chunks(list, size = 400) {
  const result = []
  for (let index = 0; index < list.length; index += size) result.push(list.slice(index, index + size))
  return result
}

function normalizeIds(userIds) {
  return [...new Set((Array.isArray(userIds) ? userIds : [userIds]).map((id) => String(id ?? '')).filter(Boolean))]
}

export function rankKeysForUsers(userIds) {
  const ids = normalizeIds(userIds)
  const pointsByUser = new Map()

  for (const part of chunks(ids)) {
    const rows = db
      .select({ userId: userBadges.userId, tierCode: userBadges.tierCode })
      .from(userBadges)
      .where(inArray(userBadges.userId, part))
      .all()

    for (const row of rows) {
      pointsByUser.set(row.userId, (pointsByUser.get(row.userId) || 0) + badgeTierPoints(row.tierCode))
    }
  }

  const result = new Map()
  for (const id of ids) {
    result.set(id, badgeRankForPoints(pointsByUser.get(id) || 0).key)
  }

  return result
}

export function rankKeyForUser(userId) {
  const id = String(userId ?? '')
  if (!id) return badgeRankForPoints(0).key

  return rankKeysForUsers([id]).get(id) || badgeRankForPoints(0).key
}

// В публичных карточках рамка подчиняется тем же правилам приватности, что и
// блок значков: при выключенном showStats или скрытом профиле ранг не светим
export function publicRankKey(user, rankKey) {
  if (!user || !rankKey) return ''
  if (user.showStats === false) return ''
  if (normalizeProfileVisibility(user.profileVisibility) === 'hidden') return ''

  return rankKey
}
