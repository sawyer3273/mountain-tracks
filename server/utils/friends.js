import { randomUUID } from 'node:crypto'
import { and, count, eq, inArray, or } from 'drizzle-orm'
import { createError } from 'h3'
import {
  FRIEND_ACCEPTED,
  FRIEND_DAILY_REQUEST_LIMIT,
  FRIEND_DAILY_REQUEST_WINDOW_MS,
  FRIEND_DECLINED,
  FRIEND_OUTGOING_MAX,
  FRIEND_PENDING,
  FRIEND_STATE_BLOCKED,
  FRIEND_STATE_GUEST,
  FRIEND_STATE_SELF,
  FRIENDS_MAX,
  canSendFriendRequestAfterDecline,
  canShowFriendsCount,
  canViewCompanionsList,
  canViewFriendsList,
  friendDeclineCooldownDaysLeft,
  friendStateFromRow,
  normalizeFriendPair,
  privacySettingsFromUser
} from '#shared/utils/friends'
import { normalizeProfileVisibility } from '#shared/utils/publicProfile'
import { db, friendships, users } from './db'
import { clearCompanionsCache } from './companionsCache'
import { avatarUrlFor, displayNameOf } from './profilePublic'
import { hitLimit } from './rateLimit'
import { publicRankKey, rankKeysForUsers } from './userRanks'
import { isUserBlocked } from './userBlocks'

// Дружба: заявки, взаимное подтверждение, лимиты и списки. Все проверки прав и
// лимитов — на сервере, эндпоинты только передают пользователя из сессии.
// Встречная заявка на pending сразу становится дружбой (автоподтверждение).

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

function findPairRow(firstId, secondId) {
  const pair = normalizeFriendPair(firstId, secondId)
  if (!pair) return null

  return (
    db
      .select()
      .from(friendships)
      .where(and(eq(friendships.userLowId, pair.lowId), eq(friendships.userHighId, pair.highId)))
      .get() ?? null
  )
}

function findRowById(id) {
  return db.select().from(friendships).where(eq(friendships.id, String(id ?? ''))).get() ?? null
}

function loadUsersByIds(ids) {
  const rows = []
  for (const part of chunks([...new Set(ids)])) {
    if (!part.length) continue
    rows.push(...db.select().from(users).where(inArray(users.id, part)).all())
  }
  return new Map(rows.map((row) => [row.id, row]))
}

export function isFriends(firstId, secondId) {
  const row = findPairRow(firstId, secondId)
  return Boolean(row && row.status === FRIEND_ACCEPTED)
}

function acceptedCount(userId) {
  const row = db
    .select({ value: count() })
    .from(friendships)
    .where(
      and(
        eq(friendships.status, FRIEND_ACCEPTED),
        or(eq(friendships.userLowId, String(userId)), eq(friendships.userHighId, String(userId)))
      )
    )
    .get()

  return Number(row?.value) || 0
}

export function friendsCounts(userId) {
  const id = String(userId ?? '')
  const incoming = db
    .select({ value: count() })
    .from(friendships)
    .where(and(eq(friendships.addresseeId, id), eq(friendships.status, FRIEND_PENDING)))
    .get()
  const outgoing = db
    .select({ value: count() })
    .from(friendships)
    .where(and(eq(friendships.requesterId, id), eq(friendships.status, FRIEND_PENDING)))
    .get()

  return {
    friendsCount: acceptedCount(id),
    incomingCount: Number(incoming?.value) || 0,
    outgoingCount: Number(outgoing?.value) || 0
  }
}

function assertCapacity(userId, otherId = null) {
  if (acceptedCount(userId) >= FRIENDS_MAX) {
    throw createError({ statusCode: 409, message: `Достигнут лимит друзей: ${FRIENDS_MAX}` })
  }
  if (otherId && acceptedCount(otherId) >= FRIENDS_MAX) {
    throw createError({ statusCode: 409, message: `У пользователя уже ${FRIENDS_MAX} друзей` })
  }
}

function outgoingCount(userId) {
  const row = db
    .select({ value: count() })
    .from(friendships)
    .where(and(eq(friendships.requesterId, userId), eq(friendships.status, FRIEND_PENDING)))
    .get()

  return Number(row?.value) || 0
}

function assertNotBlocked(user, target) {
  if (isUserBlocked(user.id) || isUserBlocked(target.id)) {
    throw createError({ statusCode: 403, message: 'Пользователь заблокирован' })
  }
}

// Короткая карточка пользователя для списков. Скрытый профиль показываем без
// ссылки и без аватара: имя и аватар по умолчанию, username наружу не отдаём
export function friendCard(user, extra = {}, rankKey = '') {
  const hidden = normalizeProfileVisibility(user?.profileVisibility) === 'hidden'
  const username = user?.username || user?.login || ''

  return {
    username: hidden ? null : username,
    name: displayNameOf(user),
    avatarUrl: hidden ? null : avatarUrlFor(user, 64),
    profileHidden: hidden,
    rankKey: publicRankKey(user, rankKey),
    ...extra
  }
}

export function parseFriendsLimit(value, fallback = 12) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback

  return Math.min(24, Math.max(1, Math.trunc(number)))
}

export function profileFriendRelation(viewer, target) {
  if (!viewer) return { state: FRIEND_STATE_GUEST, requestId: null }
  if (viewer.id === target.id) return { state: FRIEND_STATE_SELF, requestId: null }
  if (isUserBlocked(target.id) || isUserBlocked(viewer.id)) {
    return { state: FRIEND_STATE_BLOCKED, requestId: null }
  }

  const row = findPairRow(viewer.id, target.id)
  const state = friendStateFromRow(row, viewer.id)
  // id нужен и отправителю (отмена своей заявки), и адресату (принять/отклонить)
  const requestId = row && row.status === FRIEND_PENDING ? row.id : null

  return { state, requestId }
}

// Блоки и счётчики для шапки чужого/своего профиля. Приватность проверяется
// здесь, а не на клиенте
export function profileSocialInfo(target, viewer, isOwner) {
  const settings = privacySettingsFromUser(target)
  const isFriend = Boolean(viewer && viewer.id !== target.id && isFriends(viewer.id, target.id))
  const canViewFriends = canViewFriendsList(settings, { isOwner, isFriend })
  const canShowCount = canShowFriendsCount(settings, { isOwner })
  const options = { isOwner, isFriend }

  return {
    friends: {
      canViewList: canViewFriends,
      count: canShowCount && canViewFriends ? acceptedCount(target.id) : null
    },
    companions: {
      canViewList: canViewCompanionsList(settings, options)
    }
  }
}

// Отправка заявки: встречная pending-заявка сразу становится дружбой.
// Отказ хранится в строке, повтор разрешён через 30 дней
export function sendFriendRequest(user, target) {
  if (!user?.id || !target?.id) throw createError({ statusCode: 400, message: 'Неверный запрос' })
  if (user.id === target.id) {
    throw createError({ statusCode: 400, message: 'Нельзя добавить самого себя' })
  }
  assertNotBlocked(user, target)

  const existing = findPairRow(user.id, target.id)
  const now = new Date().toISOString()

  if (existing) {
    if (existing.status === FRIEND_ACCEPTED) {
      throw createError({ statusCode: 409, message: 'Вы уже друзья' })
    }

    if (existing.status === FRIEND_PENDING) {
      if (existing.requesterId === user.id) {
        throw createError({ statusCode: 409, message: 'Заявка уже отправлена' })
      }

      assertCapacity(user.id, target.id)
      db.update(friendships)
        .set({ status: FRIEND_ACCEPTED, respondedAt: now })
        .where(and(eq(friendships.id, existing.id), eq(friendships.status, FRIEND_PENDING)))
        .run()
      clearCompanionsCache()

      return { status: FRIEND_ACCEPTED, autoAccepted: true, requestId: existing.id }
    }

    if (existing.status === FRIEND_DECLINED && existing.requesterId === user.id) {
      if (!canSendFriendRequestAfterDecline(existing.respondedAt)) {
        const days = friendDeclineCooldownDaysLeft(existing.respondedAt)
        throw createError({
          statusCode: 409,
          message: `Повторную заявку можно отправить через ${days} дн.`
        })
      }
    }
  }

  assertCapacity(user.id)
  if (outgoingCount(user.id) >= FRIEND_OUTGOING_MAX) {
    throw createError({
      statusCode: 409,
      message: `Не больше ${FRIEND_OUTGOING_MAX} исходящих заявок одновременно`
    })
  }

  const limit = hitLimit(
    `friends:send:${user.id}`,
    FRIEND_DAILY_REQUEST_LIMIT,
    FRIEND_DAILY_REQUEST_WINDOW_MS
  )
  if (!limit.allowed) {
    throw createError({
      statusCode: 429,
      message: 'Слишком много заявок за сутки. Попробуйте позже',
      data: { retryAfterSeconds: limit.retryAfterSeconds }
    })
  }

  const pair = normalizeFriendPair(user.id, target.id)

  if (existing) {
    db.update(friendships)
      .set({
        requesterId: user.id,
        addresseeId: target.id,
        status: FRIEND_PENDING,
        createdAt: now,
        respondedAt: null
      })
      .where(eq(friendships.id, existing.id))
      .run()

    return { status: FRIEND_PENDING, autoAccepted: false, requestId: existing.id }
  }

  const id = randomUUID()
  try {
    db.insert(friendships)
      .values({
        id,
        userLowId: pair.lowId,
        userHighId: pair.highId,
        requesterId: user.id,
        addresseeId: target.id,
        status: FRIEND_PENDING,
        createdAt: now,
        respondedAt: null
      })
      .run()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('UNIQUE constraint') || error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      throw createError({ statusCode: 409, message: 'Заявка уже отправлена' })
    }
    throw error
  }

  return { status: FRIEND_PENDING, autoAccepted: false, requestId: id }
}

export function cancelFriendRequest(user, friendshipId) {
  const row = findRowById(friendshipId)
  if (!row || row.requesterId !== user.id || row.status !== FRIEND_PENDING) {
    throw createError({ statusCode: 404, message: 'Заявка не найдена' })
  }

  db.delete(friendships).where(eq(friendships.id, row.id)).run()

  return { status: null }
}

export function acceptFriendRequest(user, friendshipId) {
  const row = findRowById(friendshipId)
  if (!row || row.addresseeId !== user.id || row.status !== FRIEND_PENDING) {
    throw createError({ statusCode: 404, message: 'Заявка не найдена' })
  }

  const requester = db.select().from(users).where(eq(users.id, row.requesterId)).get() ?? null
  if (!requester) throw createError({ statusCode: 404, message: 'Заявка не найдена' })
  assertNotBlocked(user, requester)
  assertCapacity(user.id, requester.id)

  const now = new Date().toISOString()
  db.update(friendships)
    .set({ status: FRIEND_ACCEPTED, respondedAt: now })
    .where(and(eq(friendships.id, row.id), eq(friendships.status, FRIEND_PENDING)))
    .run()
  clearCompanionsCache()

  return { status: FRIEND_ACCEPTED, friendshipId: row.id }
}

export function declineFriendRequest(user, friendshipId) {
  const row = findRowById(friendshipId)
  if (!row || row.addresseeId !== user.id || row.status !== FRIEND_PENDING) {
    throw createError({ statusCode: 404, message: 'Заявка не найдена' })
  }

  db.update(friendships)
    .set({ status: FRIEND_DECLINED, respondedAt: new Date().toISOString() })
    .where(and(eq(friendships.id, row.id), eq(friendships.status, FRIEND_PENDING)))
    .run()

  return { status: FRIEND_DECLINED, friendshipId: row.id }
}

export function removeFriend(user, target) {
  if (!user?.id || !target?.id) throw createError({ statusCode: 400, message: 'Неверный запрос' })

  const row = findPairRow(user.id, target.id)
  if (!row || row.status !== FRIEND_ACCEPTED) {
    throw createError({ statusCode: 404, message: 'Дружба не найдена' })
  }

  db.delete(friendships).where(eq(friendships.id, row.id)).run()
  clearCompanionsCache()

  return { status: null }
}

// Удаление всех связей пользователя: используется при блокировке админом
export function purgeFriendships(userId) {
  const id = String(userId ?? '')
  if (!id) return

  db.delete(friendships)
    .where(or(eq(friendships.userLowId, id), eq(friendships.userHighId, id)))
    .run()
  clearCompanionsCache()
}

function matchesQuery(card, query) {
  const term = String(query ?? '').trim().toLowerCase()
  if (!term) return true

  const fields = [card.name]
  if (!card.profileHidden && card.username) fields.push(card.username)

  return fields.some((value) => String(value ?? '').toLowerCase().includes(term))
}

function paginate(items, { cursor, limit }) {
  const offset = decodeOffset(cursor)
  const page = items.slice(offset, offset + limit)
  const nextOffset = offset + page.length

  return {
    items: page,
    total: items.length,
    nextCursor: nextOffset < items.length ? encodeOffset(nextOffset) : null
  }
}

// Друзья профиля: подтверждённые связи, по алфавиту. Поиск идёт по имени и
// username, но у скрытого профиля username не участвует и не раскрывается
export function listFriends(target, { cursor, q, limit = 12 } = {}) {
  const id = String(target?.id ?? '')
  const rows = db
    .select()
    .from(friendships)
    .where(
      and(
        eq(friendships.status, FRIEND_ACCEPTED),
        or(eq(friendships.userLowId, id), eq(friendships.userHighId, id))
      )
    )
    .all()
  const otherIds = rows.map((row) => (row.userLowId === id ? row.userHighId : row.userLowId))
  const usersById = loadUsersByIds(otherIds)
  const rankKeys = rankKeysForUsers(otherIds)

  const all = rows
    .map((row) => {
      const otherId = row.userLowId === id ? row.userHighId : row.userLowId
      const user = usersById.get(otherId)
      if (!user) return null

      return friendCard(
        user,
        { since: row.respondedAt || row.createdAt },
        rankKeys.get(user.id) || ''
      )
    })
    .filter(Boolean)
    .filter((card) => matchesQuery(card, q))

  all.sort((a, b) => {
    const byName = a.name.localeCompare(b.name, 'ru')
    return byName || String(a.username ?? '').localeCompare(String(b.username ?? ''))
  })

  const page = paginate(all, { cursor, limit })
  return { friends: page.items, total: page.total, nextCursor: page.nextCursor }
}

// Заявки: входящие (кому я) или исходящие (от кого я), свежие сверху
export function listFriendRequests(user, type, { cursor, q, limit = 12 } = {}) {
  const id = String(user?.id ?? '')
  const incoming = type !== 'outgoing'
  const rows = db
    .select()
    .from(friendships)
    .where(
      incoming
        ? and(eq(friendships.addresseeId, id), eq(friendships.status, FRIEND_PENDING))
        : and(eq(friendships.requesterId, id), eq(friendships.status, FRIEND_PENDING))
    )
    .all()
  const otherIds = rows.map((row) => (incoming ? row.requesterId : row.addresseeId))
  const usersById = loadUsersByIds(otherIds)
  const rankKeys = rankKeysForUsers(otherIds)

  const all = rows
    .map((row) => {
      const otherId = incoming ? row.requesterId : row.addresseeId
      const other = usersById.get(otherId)
      if (!other) return null

      return {
        id: row.id,
        direction: incoming ? 'incoming' : 'outgoing',
        createdAt: row.createdAt,
        user: friendCard(other, {}, rankKeys.get(other.id) || '')
      }
    })
    .filter(Boolean)
    .filter((item) => matchesQuery(item.user, q))
    .sort(
      (a, b) =>
        String(b.createdAt).localeCompare(String(a.createdAt)) ||
        String(a.id).localeCompare(String(b.id))
    )

  const page = paginate(all, { cursor, limit })
  return { requests: page.items, total: page.total, nextCursor: page.nextCursor }
}
