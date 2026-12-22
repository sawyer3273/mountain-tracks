import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq } from 'drizzle-orm'
import { createError } from 'h3'
import {
  PARTICIPANT_APPROVED,
  PARTICIPANT_PENDING,
  PARTICIPANT_REJECTED,
  normalizeParticipantStatus,
  rejectCooldownDaysLeft
} from '#shared/utils/trackParticipants'
import { TRACK_PUBLIC, normalizeTrackVisibility } from '#shared/utils/trackVisibility'
import {
  db,
  trackParticipants as trackParticipantsTable,
  tracks as tracksTable,
  users as usersTable
} from './db'
import { clearCompanionsCache } from './companionsCache'
import { avatarUrlFor, displayNameOf } from './profilePublic'
import { publicRankKey, rankKeysForUsers } from './userRanks'
import { findTrackById } from './trackStorage'
import { safeRecalculateUserBadges } from './badgeEngine'

// Заявки на участие в чужом треке и подтверждённые участники. Владелец трека
// подтверждает или отклоняет заявки, сам трек при этом не меняется. Все проверки
// прав — здесь, эндпоинты только передают пользователя из сессии.

function trackOr404(trackId) {
  const track = findTrackById(trackId)

  if (!track) throw createError({ statusCode: 404, message: 'Трек не найден' })

  return track
}

function assertOwner(track, user) {
  if (track.ownerId !== user?.id) {
    throw createError({
      statusCode: 403,
      message: 'Только владелец трека может рассматривать заявки'
    })
  }
}

function findRow(trackId, userId) {
  return (
    db
      .select()
      .from(trackParticipantsTable)
      .where(
        and(
          eq(trackParticipantsTable.trackId, String(trackId ?? '')),
          eq(trackParticipantsTable.userId, String(userId ?? ''))
        )
      )
      .get() ?? null
  )
}

function isUniqueConflict(error) {
  const code = error?.code ?? ''
  const message = error instanceof Error ? error.message : String(error)

  return code === 'SQLITE_CONSTRAINT_UNIQUE' || message.includes('UNIQUE constraint')
}

// Заявка на участие в чужом публичном треке. Повторная после отказа — только
// когда прошла пауза REJECT_COOLDOWN_DAYS
export function joinTrack(user, trackId) {
  const track = trackOr404(trackId)

  if (track.ownerId === user.id) {
    throw createError({ statusCode: 400, message: 'Это ваш трек — вы его владелец' })
  }

  if (normalizeTrackVisibility(track.visibility) !== TRACK_PUBLIC) {
    throw createError({
      statusCode: 403,
      message: 'Заявку можно подать только на публичный трек'
    })
  }

  const existing = findRow(track.id, user.id)
  const now = new Date().toISOString()

  if (existing) {
    if (existing.status === PARTICIPANT_PENDING) {
      throw createError({ statusCode: 409, message: 'Заявка уже отправлена' })
    }

    if (existing.status === PARTICIPANT_APPROVED) {
      throw createError({ statusCode: 409, message: 'Вы уже участвуете в этом треке' })
    }

    if (existing.status === PARTICIPANT_REJECTED) {
      const daysLeft = rejectCooldownDaysLeft(existing.decidedAt)

      if (daysLeft > 0) {
        throw createError({
          statusCode: 409,
          message: `Повторную заявку можно подать через ${daysLeft} дн.`
        })
      }

      db.update(trackParticipantsTable)
        .set({
          status: PARTICIPANT_PENDING,
          createdAt: now,
          decidedAt: null,
          decidedBy: null
        })
        .where(eq(trackParticipantsTable.id, existing.id))
        .run()

      return { status: PARTICIPANT_PENDING }
    }
  }

  try {
    db.insert(trackParticipantsTable)
      .values({
        id: randomUUID(),
        trackId: track.id,
        userId: user.id,
        status: PARTICIPANT_PENDING,
        createdAt: now
      })
      .run()
  } catch (error) {
    // Две одновременные заявки от одного человека: вторая упирается в уникальный
    // индекс track_id + user_id — отвечаем так же, как при уже существующей заявке
    if (isUniqueConflict(error)) {
      throw createError({ statusCode: 409, message: 'Заявка уже отправлена' })
    }

    throw error
  }

  return { status: PARTICIPANT_PENDING }
}

// Отмена заявки или выход из участников: свою запись человек удаляет сам
export function cancelJoin(user, trackId) {
  const row = findRow(trackId, user.id)

  if (!row) throw createError({ statusCode: 404, message: 'Заявка не найдена' })

  db.delete(trackParticipantsTable).where(eq(trackParticipantsTable.id, row.id)).run()
  clearCompanionsCache()
  if (row.status === PARTICIPANT_APPROVED) safeRecalculateUserBadges(user.id)

  return { status: null }
}

// Карточка человека в списках участия: имя как в шапке (displayName, иначе логин),
// аватар и ранг с теми же правилами приватности, что у друзей и комментариев
function participantCard(row, rankKey = '') {
  const user = {
    id: row.userId,
    login: row.login,
    username: row.username,
    displayName: row.displayName,
    avatarKey: row.avatarKey,
    showStats: row.showStats,
    profileVisibility: row.profileVisibility
  }

  return {
    userId: row.userId,
    username: row.username || row.login || '',
    name: displayNameOf(user),
    avatarUrl: avatarUrlFor(user, 64),
    rankKey: publicRankKey(user, rankKey)
  }
}

// Участники трека и — только владельцу — очередь заявок. Гость и посторонний
// видят лишь подтверждённых участников: чужие заявки не раскрываем
export function listParticipants(trackId, viewer = null) {
  const track = trackOr404(trackId)
  const userFields = {
    login: usersTable.login,
    username: usersTable.username,
    displayName: usersTable.displayName,
    avatarKey: usersTable.avatarKey,
    showStats: usersTable.showStats,
    profileVisibility: usersTable.profileVisibility
  }
  const rows = db
    .select({
      userId: trackParticipantsTable.userId,
      ...userFields,
      status: trackParticipantsTable.status,
      createdAt: trackParticipantsTable.createdAt,
      decidedAt: trackParticipantsTable.decidedAt
    })
    .from(trackParticipantsTable)
    .innerJoin(usersTable, eq(usersTable.id, trackParticipantsTable.userId))
    .where(eq(trackParticipantsTable.trackId, track.id))
    .orderBy(asc(trackParticipantsTable.createdAt))
    .all()

  const isOwner = Boolean(viewer && viewer.id === track.ownerId)
  const approved = rows.filter((row) => row.status === PARTICIPANT_APPROVED)
  const pending = isOwner ? rows.filter((row) => row.status === PARTICIPANT_PENDING) : []
  const myRow = viewer ? rows.find((row) => row.userId === viewer.id) : null
  const ownerRow = db
    .select(userFields)
    .from(usersTable)
    .where(eq(usersTable.id, track.ownerId))
    .get()
  const rankKeys = rankKeysForUsers([
    track.ownerId,
    ...approved.map((row) => row.userId),
    ...pending.map((row) => row.userId)
  ])

  return {
    trackId: track.id,
    isOwner,
    owner: ownerRow
      ? participantCard(
          { userId: track.ownerId, ...ownerRow },
          rankKeys.get(track.ownerId) || ''
        )
      : null,
    myStatus: normalizeParticipantStatus(myRow?.status),
    // Владелец — всегда участник трека: счётчик считает его вместе с подтверждёнными
    count: approved.length + (ownerRow ? 1 : 0),
    participants: approved.map((row) =>
      participantCard(row, rankKeys.get(row.userId) || '')
    ),
    pending: pending.map((row) => ({
      ...participantCard(row, rankKeys.get(row.userId) || ''),
      createdAt: row.createdAt
    }))
  }
}


// Входящие заявки владельца: по всем его трекам, свежие сверху
export function listIncomingRequests(owner) {
  const requests = db
    .select({
      trackId: trackParticipantsTable.trackId,
      trackName: tracksTable.name,
      userId: trackParticipantsTable.userId,
      username: usersTable.login,
      createdAt: trackParticipantsTable.createdAt
    })
    .from(trackParticipantsTable)
    .innerJoin(tracksTable, eq(tracksTable.id, trackParticipantsTable.trackId))
    .innerJoin(usersTable, eq(usersTable.id, trackParticipantsTable.userId))
    .where(
      and(
        eq(tracksTable.userId, owner.id),
        eq(trackParticipantsTable.status, PARTICIPANT_PENDING)
      )
    )
    .orderBy(desc(trackParticipantsTable.createdAt))
    .all()

  return { requests, count: requests.length }
}

// Решение владельца по заявке: подтвердить или отклонить
export function decideRequest(owner, trackId, userId, decision) {
  if (decision !== 'approve' && decision !== 'reject') {
    throw createError({ statusCode: 400, message: 'Неизвестное решение по заявке' })
  }

  const track = trackOr404(trackId)
  assertOwner(track, owner)

  const row = findRow(track.id, userId)
  if (!row || row.status !== PARTICIPANT_PENDING) {
    throw createError({ statusCode: 404, message: 'Заявка не найдена' })
  }

  const status = decision === 'approve' ? PARTICIPANT_APPROVED : PARTICIPANT_REJECTED

  db.update(trackParticipantsTable)
    .set({
      status,
      decidedAt: new Date().toISOString(),
      decidedBy: owner.id
    })
    .where(
      and(
        eq(trackParticipantsTable.id, row.id),
        eq(trackParticipantsTable.status, PARTICIPANT_PENDING)
      )
    )
    .run()
  if (status === PARTICIPANT_APPROVED) {
    clearCompanionsCache()
    safeRecalculateUserBadges(row.userId, { trackId: track.id })
  }

  return { trackId: track.id, userId: row.userId, status }
}

// Владелец убирает участника из трека (или удаляет заявку из очереди)
export function removeParticipant(owner, trackId, userId) {
  const track = trackOr404(trackId)
  assertOwner(track, owner)

  const row = findRow(track.id, userId)
  if (!row) throw createError({ statusCode: 404, message: 'Участник не найден' })

  db.delete(trackParticipantsTable).where(eq(trackParticipantsTable.id, row.id)).run()
  if (row.status === PARTICIPANT_APPROVED) {
    clearCompanionsCache()
    safeRecalculateUserBadges(row.userId)
  }

  return { trackId: track.id, userId: row.userId, removed: row.status }
}
