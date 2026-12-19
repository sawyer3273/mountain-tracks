import { inArray } from 'drizzle-orm'
import { COMPANIONS_PAGE_SIZE, isShownInCompanions, privacySettingsFromUser } from '#shared/utils/friends'
import { normalizeProfileVisibility } from '#shared/utils/publicProfile'
import { TRACK_PUBLIC, normalizeTrackVisibility } from '#shared/utils/trackVisibility'
import { isAdminUser } from './admins'
import { cachedCompanions } from './companionsCache'
import { db, sqlite, users } from './db'
import { friendCard, isFriends } from './friends'
import { avatarUrlFor, displayNameOf } from './profilePublic'
import { rankKeyForUser, rankKeysForUsers } from './userRanks'

// «С кем ходил»: люди, с которыми владелец профиля вместе был в походах.
// Связь считаем только по парам «владелец трека — подтверждённый участник»
// (или наоборот), без объединения двух участников чужого трека.
// Тяжёлый агрегат кэшируем на 5 минут, а приватность, скрытые профили и метку
// «Друг» накладываем на каждый запрос свежими.

function chunks(list, size = 200) {
  const result = []
  for (let index = 0; index < list.length; index += size) result.push(list.slice(index, index + size))
  return result
}

function encodeOffset(offset) {
  return Buffer.from(`o:${Math.max(0, offset)}`, 'utf8').toString('base64url')
}

function decodeOffset(cursor) {
  if (!cursor || typeof cursor !== 'string') return 0
  try {
    const match = /^o:(\d+)$/.exec(Buffer.from(cursor, 'base64url').toString('utf8'))
    return match ? Math.max(0, Number(match[1])) : 0
  } catch {
    return 0
  }
}

const COMPANION_STATS_SQL = `
  SELECT companion_id, COUNT(DISTINCT track_id) AS tracks_count, MAX(last_at) AS last_at
  FROM (
    SELECT tp.user_id AS companion_id, t.id AS track_id,
      COALESCE(NULLIF(t.started_at, ''), t.created_at) AS last_at
    FROM tracks t
    JOIN track_participants tp ON tp.track_id = t.id
      AND tp.status = 'approved'
      AND tp.user_id <> t.user_id
    WHERE t.user_id = ?
    UNION ALL
    SELECT t.user_id AS companion_id, t.id AS track_id,
      COALESCE(NULLIF(t.started_at, ''), t.created_at) AS last_at
    FROM track_participants tp
    JOIN tracks t ON t.id = tp.track_id
    WHERE tp.user_id = ?
      AND tp.status = 'approved'
      AND t.user_id <> tp.user_id
  )
  GROUP BY companion_id
`

function companionStats(targetId) {
  return cachedCompanions(`companions:${targetId}`, () =>
    sqlite.prepare(COMPANION_STATS_SQL).all(targetId, targetId)
  )
}

function loadUsersByIds(ids) {
  const rows = []
  for (const part of chunks([...new Set(ids)])) {
    if (!part.length) continue
    rows.push(...db.select().from(users).where(inArray(users.id, part)).all())
  }
  return new Map(rows.map((row) => [row.id, row]))
}

function matchesQuery(card, query) {
  const term = String(query ?? '').trim().toLowerCase()
  if (!term) return true

  const fields = [card.name]
  if (!card.profileHidden && card.username) fields.push(card.username)

  return fields.some((value) => String(value ?? '').toLowerCase().includes(term))
}

function companionCards(target) {
  const stats = companionStats(target.id)
  if (!stats.length) return stats

  const usersById = loadUsersByIds(stats.map((row) => row.companion_id))
  const rankKeys = rankKeysForUsers(stats.map((row) => row.companion_id))
  const cards = []

  for (const stat of stats) {
    const user = usersById.get(stat.companion_id)
    if (!user) continue
    if (!isShownInCompanions(privacySettingsFromUser(user))) continue

    cards.push({
      userId: user.id,
      ...friendCard(
        user,
        {
          tracksCount: Number(stat.tracks_count) || 0,
          lastTogetherAt: stat.last_at || null,
          isFriend: isFriends(target.id, user.id),
          canShowTracks: normalizeProfileVisibility(user.profileVisibility) !== 'hidden'
        },
        rankKeys.get(user.id) || ''
      )
    })
  }

  cards.sort((a, b) => {
    const byTracks = (b.tracksCount || 0) - (a.tracksCount || 0)
    if (byTracks) return byTracks
    const byDate = String(b.lastTogetherAt || '').localeCompare(String(a.lastTogetherAt || ''))
    if (byDate) return byDate
    return a.name.localeCompare(b.name, 'ru')
  })

  return cards
}

// Проверка, что пара действительно была в общем походе и что собеседник не
// скрыл себя из списков. Нужна перед отдачей общих треков по прямой ссылке
export function isListedCompanion(target, companion) {
  if (!target?.id || !companion?.id) return false
  if (normalizeProfileVisibility(companion.profileVisibility) === 'hidden') return false
  if (!isShownInCompanions(privacySettingsFromUser(companion))) return false

  return companionStats(target.id).some((row) => row.companion_id === companion.id)
}

export function listCompanions(target, { cursor, q, limit = COMPANIONS_PAGE_SIZE } = {}) {
  const all = companionCards(target).filter((card) => matchesQuery(card, q))
  const offset = decodeOffset(cursor)
  const page = all.slice(offset, offset + limit)
  const nextOffset = offset + page.length

  return {
    companions: page.map(({ userId, ...card }) => card),
    total: all.length,
    nextCursor: nextOffset < all.length ? encodeOffset(nextOffset) : null
  }
}

// Общие треки пары: владелец — один из них, подтверждённый участник — другой.
// Приватные и скрытые треки не показываем тому, у кого нет доступа (владелец,
// подтверждённый участник, админ), гостю остаются только публичные
export function commonTracks(target, companion, viewer = null) {
  const rows = sqlite
    .prepare(
      `
      SELECT * FROM (
        SELECT t.id, t.name, t.slug, t.started_at, t.created_at, t.distance_km, t.ascent_m,
          t.moving_time_min, t.visibility, t.user_id
        FROM tracks t
        WHERE t.user_id = ?
          AND EXISTS (
            SELECT 1 FROM track_participants tp
            WHERE tp.track_id = t.id AND tp.user_id = ? AND tp.status = 'approved'
          )
        UNION
        SELECT t.id, t.name, t.slug, t.started_at, t.created_at, t.distance_km, t.ascent_m,
          t.moving_time_min, t.visibility, t.user_id
        FROM tracks t
        WHERE t.user_id = ?
          AND EXISTS (
            SELECT 1 FROM track_participants tp
            WHERE tp.track_id = t.id AND tp.user_id = ? AND tp.status = 'approved'
          )
      )
      ORDER BY COALESCE(NULLIF(started_at, ''), created_at) DESC, created_at DESC, id DESC
    `
    )
    .all(target.id, companion.id, companion.id, target.id)

  const viewerId = viewer?.id ?? null
  const admin = isAdminUser(viewer)
  const restrictedIds = rows
    .filter((row) => normalizeTrackVisibility(row.visibility) !== TRACK_PUBLIC)
    .map((row) => row.id)
  const viewerParticipantIds = new Set()

  if (viewerId && restrictedIds.length) {
    for (const part of chunks(restrictedIds)) {
      const placeholders = part.map(() => '?').join(',')
      const allowed = sqlite
        .prepare(
          `SELECT track_id FROM track_participants
           WHERE status = 'approved' AND user_id = ? AND track_id IN (${placeholders})`
        )
        .all(viewerId, ...part)

      for (const row of allowed) viewerParticipantIds.add(row.track_id)
    }
  }

  const visible = rows.filter((row) => {
    if (normalizeTrackVisibility(row.visibility) === TRACK_PUBLIC) return true
    if (!viewerId) return false

    return viewerId === row.user_id || admin || viewerParticipantIds.has(row.id)
  })

  return {
    companion: {
      ...friendCard(companion, {}, rankKeyForUser(companion.id)),
      tracksCount: visible.length
    },
    tracks: visible.map((row) => {
      const owner = row.user_id === target.id ? target : companion

      return {
        id: row.id,
        slug: row.slug ?? null,
        name: row.name,
        startedAt: row.started_at || null,
        createdAt: row.created_at,
        distanceKm: Number(row.distance_km) || 0,
        ascentM: Math.round(Number(row.ascent_m) || 0),
        movingTimeMin: Number(row.moving_time_min) || 0,
        ownerUsername: owner.username || owner.login || '',
        ownerName: displayNameOf(owner),
        ownerAvatarUrl: avatarUrlFor(owner, 64)
      }
    }),
    total: visible.length
  }
}

