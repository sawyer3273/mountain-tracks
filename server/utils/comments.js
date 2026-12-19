import { randomUUID } from 'node:crypto'
import { and, count, desc, eq, gte, inArray, isNull } from 'drizzle-orm'
import { createError } from 'h3'
import {
  COMMENT_DUPLICATE_WINDOW_MS,
  COMMENT_RATE_LIMIT,
  COMMENT_RATE_WINDOW_MS,
  COMMENT_TARGET_PHOTO,
  COMMENT_TARGET_POINT,
  COMMENT_TARGET_TRACK,
  DELETED_USER_NAME,
  canDeleteComment,
  canPinComment,
  commentPointKey,
  commentTargetKey,
  isCommentEditable,
  isCommentTarget,
  parseCommentPointKey,
  roundPointCoord,
  validateCommentText
} from '#shared/utils/comments'
import { TRACK_PUBLIC, normalizeTrackVisibility } from '#shared/utils/trackVisibility'
import { isAdminUser } from './admins'
import {
  commentPins,
  commentReports,
  comments as commentsTable,
  db,
  notifications as notificationsTable,
  photos as photosTable,
  trackParticipants as trackParticipantsTable,
  tracks as tracksTable,
  users as usersTable
} from './db'
import { avatarUrlFor } from './profilePublic'
import { hitLimit } from './rateLimit'
import { findTrackById } from './trackStorage'
import { publicRankKey, rankKeyForUser, rankKeysForUsers } from './userRanks'
import { isUserBlocked } from './userBlocks'

// Комментарии к треку, фото и точкам трека. Здесь собраны все проверки прав и
// видимости: эндпоинты только передают пользователя из сессии и тело запроса.
// Трек ищется по id без проверки владельца (обсуждение общее), а доступ к
// скрытым/приватным трекам решает trackForComments.

export const COMMENT_PAGE_SIZE = 20
export const NOTIFICATIONS_LIMIT = 30

function commentError(statusCode, message) {
  return createError({ statusCode, message })
}

function viewerInfo(viewer) {
  if (!viewer?.id) return null

  return { id: viewer.id, isAdmin: isAdminUser(viewer) }
}

function isApprovedParticipant(trackId, userId) {
  if (!userId) return false

  return Boolean(
    db
      .select({ id: trackParticipantsTable.id })
      .from(trackParticipantsTable)
      .where(
        and(
          eq(trackParticipantsTable.trackId, String(trackId)),
          eq(trackParticipantsTable.userId, String(userId)),
          eq(trackParticipantsTable.status, 'approved')
        )
      )
      .get()
  )
}

// Доступ к комментариям трека. Публичный трек открыт всем (гости читают),
// приватный и скрытый — только владельцу, подтверждённому участнику и админу.
// Остальным отвечаем 404, чтобы не раскрывать существование обсуждения
export function trackForComments(trackId, viewer = null) {
  const track = findTrackById(trackId)

  if (!track) throw commentError(404, 'Трек не найден')

  if (normalizeTrackVisibility(track.visibility) === TRACK_PUBLIC) return track

  const viewerId = viewer?.id ?? null

  if (
    viewerId &&
    (viewerId === track.ownerId ||
      isAdminUser(viewer) ||
      isApprovedParticipant(track.id, viewerId))
  ) {
    return track
  }

  throw commentError(404, 'Трек не найден')
}

function requireViewer(viewer) {
  if (!viewer?.id) throw commentError(401, 'Требуется вход')
}

function loadPins(trackId) {
  const rows = db
    .select({ commentId: commentPins.commentId, targetKey: commentPins.targetKey })
    .from(commentPins)
    .where(eq(commentPins.trackId, String(trackId)))
    .all()

  return {
    commentIds: new Set(rows.map((row) => row.commentId)),
    byTarget: new Map(rows.map((row) => [row.targetKey, row.commentId]))
  }
}

function commentRowSelect() {
  return db
    .select({
      comment: commentsTable,
      authorLogin: usersTable.login,
      authorUsername: usersTable.username,
      authorDisplayName: usersTable.displayName,
      authorAvatarKey: usersTable.avatarKey,
      authorShowStats: usersTable.showStats,
      authorProfileVisibility: usersTable.profileVisibility
    })
    .from(commentsTable)
    .leftJoin(usersTable, eq(usersTable.id, commentsTable.authorId))
}

// Комментарий в JSON: удалённый не отдаёт текст и автора, флаги canEdit,
// canDelete и canPin считает сервер — клиент лишь показывает кнопки
export function publicComment(
  row,
  { viewer = null, trackOwner = null, pinned = false, rankKey = '' } = {}
) {
  const comment = row.comment ?? row
  const authorLogin = row.authorLogin ?? null
  const authorDisplayName = row.authorDisplayName ?? null
  const viewerData = viewerInfo(viewer)
  const deleted = Boolean(comment.deletedAt)
  const authorRankKey = publicRankKey(
    { showStats: row.authorShowStats, profileVisibility: row.authorProfileVisibility },
    rankKey
  )

  return {
    id: comment.id,
    authorId: deleted ? null : comment.authorId ?? null,
    author: deleted
      ? null
      : comment.authorId && authorLogin
        ? {
            id: comment.authorId,
            name: authorDisplayName || authorLogin,
            username: authorLogin,
            avatarUrl: avatarUrlFor(
              {
                id: comment.authorId,
                username: row.authorUsername ?? authorLogin,
                avatarKey: row.authorAvatarKey ?? null
              },
              64
            ),
            rankKey: authorRankKey
          }
        : { id: null, username: DELETED_USER_NAME, avatarUrl: null },
    trackId: comment.trackId,
    targetType: comment.targetType,
    photoId: comment.photoId ?? null,
    lat: comment.lat ?? null,
    lon: comment.lon ?? null,
    distanceM: comment.distanceM ?? null,
    pointKey: comment.targetType === COMMENT_TARGET_POINT
      ? commentPointKey(comment.lat, comment.lon)
      : null,
    parentId: comment.parentId ?? null,
    text: deleted ? '' : comment.text,
    createdAt: comment.createdAt,
    editedAt: comment.editedAt ?? null,
    deletedAt: comment.deletedAt ?? null,
    deleted,
    edited: Boolean(comment.editedAt),
    pinned: Boolean(pinned),
    canEdit: Boolean(
      viewerData &&
        isCommentEditable({ ...comment, authorId: comment.authorId }, viewerData.id)
    ),
    canDelete: Boolean(
      viewerData &&
        !deleted &&
        canDeleteComment(
          { ...comment, authorId: comment.authorId, deletedAt: comment.deletedAt },
          viewerData,
          trackOwner
        )
    ),
    canPin: Boolean(
      viewerData &&
        canPinComment(
          { ...comment, authorId: comment.authorId, deletedAt: comment.deletedAt },
          viewerData,
          trackOwner
        )
    )
  }
}

function compareAsc(a, b) {
  const first = a.comment ?? a
  const second = b.comment ?? b
  if (first.createdAt === second.createdAt) return first.id < second.id ? -1 : 1

  return first.createdAt < second.createdAt ? -1 : 1
}

function buildThreads(rows, { viewer, trackOwner, pins, capReplies = null }) {
  const byParent = new Map()
  const rankKeys = rankKeysForUsers(rows.map((row) => row.comment.authorId))

  for (const row of rows) {
    if (!row.comment.parentId || row.comment.deletedAt) continue

    const list = byParent.get(row.comment.parentId) ?? []
    list.push(row)
    byParent.set(row.comment.parentId, list)
  }

  const roots = []

  for (const row of rows) {
    if (row.comment.parentId) continue

    const repliesRows = (byParent.get(row.comment.id) ?? []).sort(compareAsc)
    if (row.comment.deletedAt && !repliesRows.length) continue

    const allReplies = repliesRows.map((reply) =>
      publicComment(reply, {
        viewer,
        trackOwner,
        pinned: false,
        rankKey: rankKeys.get(reply.comment.authorId) || ''
      })
    )
    const replies = capReplies ? allReplies.slice(0, capReplies) : allReplies

    roots.push({
      ...publicComment(row, {
        viewer,
        trackOwner,
        pinned: pins.commentIds.has(row.comment.id),
        rankKey: rankKeys.get(row.comment.authorId) || ''
      }),
      replies,
      replyCount: allReplies.length
    })
  }

  return roots
}

function liveCount(rows) {
  return rows.filter((row) => !row.comment.deletedAt).length
}

// Полная ветка одной цели (фото или точки): корни с ответами и счётчик
export function listPhotoComments(viewer, photoId) {
  const photo = db
    .select()
    .from(photosTable)
    .where(eq(photosTable.id, String(photoId ?? '')))
    .get()

  if (!photo || !photo.trackId) throw commentError(404, 'Фото не найдено')

  const track = trackForComments(photo.trackId, viewer)
  const rows = commentRowSelect()
    .where(
      and(
        eq(commentsTable.trackId, track.id),
        eq(commentsTable.targetType, COMMENT_TARGET_PHOTO),
        eq(commentsTable.photoId, photo.id)
      )
    )
    .all()
  const pins = loadPins(track.id)
  const threads = buildThreads(rows, { viewer, trackOwner: track.ownerId, pins })
  const targetKey = commentTargetKey({ targetType: COMMENT_TARGET_PHOTO, photoId: photo.id })

  threads.sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : compareAsc(a, b)))

  return {
    trackId: track.id,
    trackOwnerId: track.ownerId,
    target: {
      targetType: COMMENT_TARGET_PHOTO,
      photoId: photo.id,
      pointKey: null,
      pinnedCommentId: pins.byTarget.get(targetKey) ?? null
    },
    comments: threads,
    total: liveCount(rows)
  }
}

export function listPointComments(viewer, trackId, key) {
  const track = trackForComments(trackId, viewer)
  const parsed = parseCommentPointKey(key)

  if (!parsed) throw commentError(400, 'Неверный ключ точки')

  const lat = roundPointCoord(parsed.lat)
  const lon = roundPointCoord(parsed.lon)
  const rows = commentRowSelect()
    .where(
      and(
        eq(commentsTable.trackId, track.id),
        eq(commentsTable.targetType, COMMENT_TARGET_POINT),
        eq(commentsTable.lat, lat),
        eq(commentsTable.lon, lon)
      )
    )
    .all()
  const pins = loadPins(track.id)
  const threads = buildThreads(rows, { viewer, trackOwner: track.ownerId, pins })
  const targetKey = commentTargetKey({ targetType: COMMENT_TARGET_POINT, lat, lon })
  const distanceM = rows.find((row) => row.comment.distanceM !== null)?.comment.distanceM ?? null

  threads.sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : compareAsc(a, b)))

  return {
    trackId: track.id,
    trackOwnerId: track.ownerId,
    target: {
      targetType: COMMENT_TARGET_POINT,
      photoId: null,
      pointKey: commentPointKey(lat, lon),
      lat,
      lon,
      distanceM,
      pinnedCommentId: pins.byTarget.get(targetKey) ?? null
    },
    comments: threads,
    total: liveCount(rows)
  }
}


// Полная ветка комментариев к самому треку (targetType = track): корни с
// ответами, закреплённый на трек комментарий и общий счётчик
export function listTrackTargetComments(viewer, trackId) {
  const track = trackForComments(trackId, viewer)
  const rows = commentRowSelect()
    .where(
      and(
        eq(commentsTable.trackId, track.id),
        eq(commentsTable.targetType, COMMENT_TARGET_TRACK)
      )
    )
    .all()
  const pins = loadPins(track.id)
  const threads = buildThreads(rows, { viewer, trackOwner: track.ownerId, pins })
  const targetKey = commentTargetKey({ targetType: COMMENT_TARGET_TRACK })

  threads.sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : compareAsc(a, b)))

  return {
    trackId: track.id,
    trackOwnerId: track.ownerId,
    target: {
      targetType: COMMENT_TARGET_TRACK,
      photoId: null,
      pointKey: null,
      pinnedCommentId: pins.byTarget.get(targetKey) ?? null
    },
    comments: threads,
    total: liveCount(rows)
  }
}


function encodeCursor(root) {
  return Buffer.from(JSON.stringify({ createdAt: root.createdAt, id: root.id })).toString(
    'base64url'
  )
}

function decodeCursor(cursor) {
  if (!cursor) return null

  try {
    const value = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'))

    if (typeof value?.createdAt !== 'string' || typeof value?.id !== 'string') return null

    return value
  } catch {
    return null
  }
}

function previewComment(row) {
  if (!row) return null

  const authorName = row.comment.authorId && row.authorLogin
    ? row.authorDisplayName || row.authorLogin
    : DELETED_USER_NAME

  return {
    id: row.comment.id,
    authorName,
    text: String(row.comment.text ?? '').slice(0, 120),
    createdAt: row.comment.createdAt,
    edited: Boolean(row.comment.editedAt)
  }
}

// Сводка комментариев трека для карты и ленты: по фото и точкам — количество,
// последний живой комментарий и закрепление. Корни ленты отдаются страницей
// (курсор — пара createdAt + id), а сводка считается по всему треку
export function listTrackComments(viewer, trackId, { cursor = '', limit = COMMENT_PAGE_SIZE } = {}) {
  const track = trackForComments(trackId, viewer)
  const rows = commentRowSelect().where(eq(commentsTable.trackId, track.id)).all()
  const pins = loadPins(track.id)
  const max = Math.min(Math.max(Math.trunc(Number(limit)) || COMMENT_PAGE_SIZE, 1), 50)
  const parsedCursor = decodeCursor(cursor)

  if (cursor && !parsedCursor) throw commentError(400, 'Неверный курсор')

  const groups = new Map()

  for (const row of rows) {
    if (row.comment.deletedAt) continue

    const key = commentTargetKey({
      targetType: row.comment.targetType,
      photoId: row.comment.photoId,
      lat: row.comment.lat,
      lon: row.comment.lon
    })

    if (!key) continue

    const group = groups.get(key) ?? {
      targetKey: key,
      targetType: row.comment.targetType,
      photoId: row.comment.photoId ?? null,
      lat: row.comment.lat ?? null,
      lon: row.comment.lon ?? null,
      distanceM: row.comment.distanceM ?? null,
      pointKey: row.comment.targetType === COMMENT_TARGET_POINT
        ? commentPointKey(row.comment.lat, row.comment.lon)
        : null,
      count: 0,
      lastRow: null
    }

    group.count += 1

    if (!group.lastRow || row.comment.createdAt >= group.lastRow.comment.createdAt) {
      group.lastRow = row
    }

    groups.set(key, group)
  }

  const photoTargets = []
  const pointTargets = []

  for (const [key, group] of groups) {
    const pinnedCommentId = pins.byTarget.get(key) ?? null
    const common = {
      targetKey: key,
      count: group.count,
      lastCommentAt: group.lastRow.comment.createdAt,
      lastComment: previewComment(group.lastRow),
      pinned: Boolean(pinnedCommentId),
      pinnedCommentId
    }

    if (group.targetType === COMMENT_TARGET_PHOTO) {
      photoTargets.push({ photoId: group.photoId, ...common })
    } else if (group.targetType === COMMENT_TARGET_POINT) {
      pointTargets.push({
        pointKey: group.pointKey,
        lat: group.lat,
        lon: group.lon,
        distanceM: group.distanceM,
        ...common
      })
    }
  }

  photoTargets.sort((a, b) => (a.lastCommentAt < b.lastCommentAt ? 1 : -1))
  pointTargets.sort((a, b) => (a.lastCommentAt < b.lastCommentAt ? 1 : -1))

  const roots = buildThreads(rows, {
    viewer,
    trackOwner: track.ownerId,
    pins,
    capReplies: 2
  })
  roots.sort((a, b) => compareAsc(b, a))

  const rest = parsedCursor
    ? roots.filter(
        (root) =>
          root.createdAt < parsedCursor.createdAt ||
          (root.createdAt === parsedCursor.createdAt && root.id < parsedCursor.id)
      )
    : roots
  const page = rest.slice(0, max)
  const hasMore = rest.length > max
  const last = page[page.length - 1]

  return {
    trackId: track.id,
    trackOwnerId: track.ownerId,
    targets: { photos: photoTargets, points: pointTargets },
    comments: page,
    nextCursor: hasMore && last ? encodeCursor(last) : null,
    hasMore
  }
}


function resolveTarget(trackId, body) {
  const targetType = body?.targetType

  if (!isCommentTarget(targetType)) {
    throw commentError(400, 'Неизвестный тип цели комментария')
  }

  if (targetType === COMMENT_TARGET_TRACK) {
    return { targetType, photoId: null, lat: null, lon: null, distanceM: null }
  }

  if (targetType === COMMENT_TARGET_PHOTO) {
    const photoId = String(body?.photoId ?? '').trim()

    if (!photoId) throw commentError(400, 'Укажите фото для комментария')

    const photo = db
      .select({ id: photosTable.id, trackId: photosTable.trackId })
      .from(photosTable)
      .where(eq(photosTable.id, photoId))
      .get()

    if (!photo) throw commentError(404, 'Фото не найдено')
    if (photo.trackId !== trackId) {
      throw commentError(400, 'Фото не привязано к этому треку')
    }

    return { targetType, photoId: photo.id, lat: null, lon: null, distanceM: null }
  }

  const lat = Number(body?.lat)
  const lon = Number(body?.lon)
  const distanceM = Number(body?.distanceM)

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw commentError(400, 'Некорректная широта точки')
  }

  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw commentError(400, 'Некорректная долгота точки')
  }

  if (!Number.isFinite(distanceM) || distanceM < 0) {
    throw commentError(400, 'Некорректное расстояние от начала трека')
  }

  return {
    targetType,
    photoId: null,
    lat: roundPointCoord(lat),
    lon: roundPointCoord(lon),
    distanceM: Math.round(distanceM * 10) / 10
  }
}

function insertNotification({ userId, type, trackId, commentId, actorId, createdAt }) {
  if (!userId || userId === actorId) return

  db.insert(notificationsTable)
    .values({
      id: randomUUID(),
      userId,
      type,
      trackId,
      commentId,
      actorId,
      createdAt,
      readAt: null
    })
    .run()
}

// Создание комментария: пишет только вошедший, которому виден трек и кто не
// заблокирован. Лимит 10 в минуту, дубль двойного клика отсекается окном
// COMMENT_DUPLICATE_WINDOW_MS, ответ на ответ превращается в ответ на корень
export function createComment(viewer, trackId, body) {
  requireViewer(viewer)

  const track = trackForComments(trackId, viewer)
  if (isUserBlocked(viewer.id)) {
    throw commentError(403, 'Комментарии для вашего аккаунта заблокированы')
  }

  const rate = hitLimit(
    `comments:create:user:${viewer.id}`,
    COMMENT_RATE_LIMIT,
    COMMENT_RATE_WINDOW_MS
  )

  if (!rate.allowed) {
    throw commentError(429, 'Слишком много комментариев, попробуйте позже')
  }

  let parent = null
  let target

  if (body?.parentId) {
    parent = db
      .select()
      .from(commentsTable)
      .where(eq(commentsTable.id, String(body.parentId)))
      .get()

    if (!parent || parent.trackId !== track.id || parent.deletedAt) {
      throw commentError(400, 'Комментарий для ответа не найден')
    }

    // Ответы только одним уровнем: ответ на ответ прикрепляем к корню
    if (parent.parentId) {
      const root = db
        .select()
        .from(commentsTable)
        .where(eq(commentsTable.id, parent.parentId))
        .get()

      if (!root || root.deletedAt) {
        throw commentError(400, 'Комментарий для ответа не найден')
      }

      parent = root
    }

    target = {
      targetType: parent.targetType,
      photoId: parent.photoId ?? null,
      lat: parent.lat ?? null,
      lon: parent.lon ?? null,
      distanceM: parent.distanceM ?? null
    }
  } else {
    target = resolveTarget(track.id, body)
  }

  const validated = validateCommentText(body?.text)
  if (!validated.ok) throw commentError(400, validated.message)

  const now = new Date().toISOString()
  const since = new Date(Date.now() - COMMENT_DUPLICATE_WINDOW_MS).toISOString()
  const targetCondition = target.targetType === COMMENT_TARGET_PHOTO
    ? eq(commentsTable.photoId, target.photoId)
    : target.targetType === COMMENT_TARGET_TRACK
      ? isNull(commentsTable.photoId)
      : and(eq(commentsTable.lat, target.lat), eq(commentsTable.lon, target.lon))
  const duplicate = db
    .select({ id: commentsTable.id })
    .from(commentsTable)
    .where(
      and(
        eq(commentsTable.authorId, viewer.id),
        eq(commentsTable.trackId, track.id),
        eq(commentsTable.targetType, target.targetType),
        targetCondition,
        parent ? eq(commentsTable.parentId, parent.id) : isNull(commentsTable.parentId),
        eq(commentsTable.text, validated.text),
        isNull(commentsTable.deletedAt),
        gte(commentsTable.createdAt, since)
      )
    )
    .get()

  if (duplicate) throw commentError(409, 'Комментарий уже отправлен')

  const row = {
    id: randomUUID(),
    authorId: viewer.id,
    trackId: track.id,
    targetType: target.targetType,
    photoId: target.photoId,
    lat: target.lat,
    lon: target.lon,
    distanceM: target.distanceM,
    parentId: parent?.id ?? null,
    text: validated.text,
    createdAt: now,
    editedAt: null,
    deletedAt: null
  }

  db.insert(commentsTable).values(row).run()

  // Уведомления: ответ — автору корня, новый комментарий — владельцу трека.
  // Если владелец и автор корня разные и не сам пишущий, уведомление получают оба
  if (parent) {
    insertNotification({
      userId: parent.authorId,
      type: 'reply',
      trackId: track.id,
      commentId: row.id,
      actorId: viewer.id,
      createdAt: now
    })
    if (track.ownerId && track.ownerId !== parent.authorId) {
      insertNotification({
        userId: track.ownerId,
        type: 'comment',
        trackId: track.id,
        commentId: row.id,
        actorId: viewer.id,
        createdAt: now
      })
    }
  } else {
    insertNotification({
      userId: track.ownerId,
      type: 'comment',
      trackId: track.id,
      commentId: row.id,
      actorId: viewer.id,
      createdAt: now
    })
  }

  return {
    comment: publicComment(
      {
        comment: row,
        authorLogin: viewer.login ?? null,
        authorUsername: viewer.username ?? null,
        authorDisplayName: viewer.displayName ?? null,
        authorAvatarKey: viewer.avatarKey ?? null,
        authorShowStats: viewer.showStats,
        authorProfileVisibility: viewer.profileVisibility
      },
      { viewer, trackOwner: track.ownerId, rankKey: rankKeyForUser(viewer.id) }
    )
  }
}


// Редактирование: только автор и только 15 минут с публикации (editedAt не
// продлевает окно). После — комментарий можно лишь удалить
export function updateComment(viewer, id, body) {
  requireViewer(viewer)

  const row = db
    .select()
    .from(commentsTable)
    .where(eq(commentsTable.id, String(id ?? '')))
    .get()

  if (!row) throw commentError(404, 'Комментарий не найден')

  const track = trackForComments(row.trackId, viewer)

  if (row.deletedAt) throw commentError(400, 'Комментарий удалён')
  if (row.authorId !== viewer.id) {
    throw commentError(403, 'Редактировать можно только свой комментарий')
  }
  if (!isCommentEditable(row, viewer.id)) {
    throw commentError(403, 'Время на редактирование истекло')
  }

  const validated = validateCommentText(body?.text)
  if (!validated.ok) throw commentError(400, validated.message)

  const editedAt = validated.text === row.text ? row.editedAt : new Date().toISOString()

  if (editedAt !== row.editedAt) {
    db.update(commentsTable)
      .set({ text: validated.text, editedAt })
      .where(eq(commentsTable.id, row.id))
      .run()
  }

  return {
    comment: publicComment(
      {
        comment: { ...row, text: validated.text, editedAt },
        authorLogin: viewer.login ?? null,
        authorUsername: viewer.username ?? null,
        authorDisplayName: viewer.displayName ?? null,
        authorAvatarKey: viewer.avatarKey ?? null,
        authorShowStats: viewer.showStats,
        authorProfileVisibility: viewer.profileVisibility
      },
      { viewer, trackOwner: track.ownerId, rankKey: rankKeyForUser(viewer.id) }
    )
  }
}

// Удаление мягкое: автор, владелец трека или админ. Корень с живыми ответами
// остаётся заглушкой «Комментарий удалён», ответы не трогаем
export function deleteComment(viewer, id) {
  requireViewer(viewer)

  const row = db
    .select()
    .from(commentsTable)
    .where(eq(commentsTable.id, String(id ?? '')))
    .get()

  if (!row) throw commentError(404, 'Комментарий не найден')

  const track = trackForComments(row.trackId, viewer)

  if (row.deletedAt) return { ok: true, id: row.id, keptAsPlaceholder: false }

  const allowed = canDeleteComment(row, viewerInfo(viewer), track.ownerId)
  if (!allowed) throw commentError(403, 'Нельзя удалить этот комментарий')

  const liveReplies = row.parentId
    ? 0
    : db
        .select({ value: count() })
        .from(commentsTable)
        .where(and(eq(commentsTable.parentId, row.id), isNull(commentsTable.deletedAt)))
        .get()?.value ?? 0

  db.update(commentsTable)
    .set({ deletedAt: new Date().toISOString(), text: '' })
    .where(eq(commentsTable.id, row.id))
    .run()
  db.delete(commentPins).where(eq(commentPins.commentId, row.id)).run()

  return { ok: true, id: row.id, keptAsPlaceholder: liveReplies > 0 }
}

// Жалоба на комментарий: одну строку на человека и комментарий, повторная
// отправка просто возвращает ok. Причина необязательна и обрезается до 500
export function reportComment(viewer, id, body) {
  requireViewer(viewer)

  const row = db
    .select()
    .from(commentsTable)
    .where(eq(commentsTable.id, String(id ?? '')))
    .get()

  if (!row) throw commentError(404, 'Комментарий не найден')

  const track = trackForComments(row.trackId, viewer)

  if (row.deletedAt) throw commentError(404, 'Комментарий не найден')

  const existing = db
    .select({ id: commentReports.id })
    .from(commentReports)
    .where(
      and(eq(commentReports.commentId, row.id), eq(commentReports.reporterId, viewer.id))
    )
    .get()

  if (existing) return { ok: true, alreadyReported: true }

  const reason = String(body?.reason ?? '').trim().slice(0, 500) || null

  db.insert(commentReports)
    .values({
      id: randomUUID(),
      commentId: row.id,
      reporterId: viewer.id,
      reason,
      createdAt: new Date().toISOString()
    })
    .run()

  return { ok: true, trackId: track.id }
}

// Закрепление комментария на цель: только владелец трека и только корневой
// живой комментарий. На цель закреплён один комментарий — новая закрепка
// заменяет прежнюю
export function pinComment(viewer, id, pinned = true) {
  requireViewer(viewer)

  const row = db
    .select()
    .from(commentsTable)
    .where(eq(commentsTable.id, String(id ?? '')))
    .get()

  if (!row) throw commentError(404, 'Комментарий не найден')

  const track = trackForComments(row.trackId, viewer)

  if (viewer.id !== track.ownerId) {
    throw commentError(403, 'Закреплять комментарии может только владелец трека')
  }
  if (row.parentId) throw commentError(400, 'Закрепить можно только корневой комментарий')
  if (row.deletedAt) throw commentError(400, 'Комментарий удалён')

  const targetKey = commentTargetKey({
    targetType: row.targetType,
    photoId: row.photoId,
    lat: row.lat,
    lon: row.lon
  })

  if (!pinned) {
    db.delete(commentPins)
      .where(and(eq(commentPins.commentId, row.id), eq(commentPins.trackId, track.id)))
      .run()

    return { ok: true, commentId: row.id, targetKey, pinned: false }
  }

  const existing = db
    .select()
    .from(commentPins)
    .where(and(eq(commentPins.trackId, track.id), eq(commentPins.targetKey, targetKey)))
    .get()
  const now = new Date().toISOString()

  if (existing) {
    db.update(commentPins)
      .set({ commentId: row.id, createdAt: now })
      .where(eq(commentPins.id, existing.id))
      .run()
  } else {
    db.insert(commentPins)
      .values({
        id: randomUUID(),
        trackId: track.id,
        targetKey,
        commentId: row.id,
        createdAt: now
      })
      .run()
  }

  return { ok: true, commentId: row.id, targetKey, pinned: true }
}


export function unreadNotificationsCount(userId) {
  if (!userId) return 0

  return (
    db
      .select({ value: count() })
      .from(notificationsTable)
      .where(
        and(eq(notificationsTable.userId, String(userId)), isNull(notificationsTable.readAt))
      )
      .get()?.value ?? 0
  )
}

// Уведомления пользователя: тип, трек, комментарий и кто его оставил. Письма и
// push не отправляем — только запись в базе и счётчик в шапке
export function listNotifications(viewer, { limit = NOTIFICATIONS_LIMIT } = {}) {
  requireViewer(viewer)

  const max = Math.min(Math.max(Math.trunc(Number(limit)) || NOTIFICATIONS_LIMIT, 1), 100)
  const rows = db
    .select({
      id: notificationsTable.id,
      type: notificationsTable.type,
      trackId: notificationsTable.trackId,
      commentId: notificationsTable.commentId,
      createdAt: notificationsTable.createdAt,
      readAt: notificationsTable.readAt,
      trackName: tracksTable.name,
      trackSlug: tracksTable.slug,
      actorLogin: usersTable.login,
      targetType: commentsTable.targetType,
      photoId: commentsTable.photoId,
      lat: commentsTable.lat,
      lon: commentsTable.lon,
      distanceM: commentsTable.distanceM,
      commentText: commentsTable.text,
      commentDeletedAt: commentsTable.deletedAt
    })
    .from(notificationsTable)
    .leftJoin(tracksTable, eq(tracksTable.id, notificationsTable.trackId))
    .leftJoin(usersTable, eq(usersTable.id, notificationsTable.actorId))
    .leftJoin(commentsTable, eq(commentsTable.id, notificationsTable.commentId))
    .where(eq(notificationsTable.userId, viewer.id))
    .orderBy(desc(notificationsTable.createdAt))
    .limit(max)
    .all()

  const items = rows
    .filter((row) => row.trackId && row.trackName)
    .map((row) => ({
      id: row.id,
      type: row.type,
      createdAt: row.createdAt,
      readAt: row.readAt ?? null,
      trackId: row.trackId,
      trackSlug: row.trackSlug ?? null,
      trackName: row.trackName ?? '',
      commentId: row.commentId ?? null,
      actorName: row.actorLogin ?? DELETED_USER_NAME,
      targetType: row.targetType ?? null,
      photoId: row.photoId ?? null,
      lat: row.lat ?? null,
      lon: row.lon ?? null,
      distanceM: row.distanceM ?? null,
      pointKey: row.targetType === COMMENT_TARGET_POINT && row.lat !== null && row.lon !== null
        ? commentPointKey(row.lat, row.lon)
        : null,
      commentText: row.commentDeletedAt ? '' : String(row.commentText ?? '').slice(0, 120)
    }))

  return { items, unread: unreadNotificationsCount(viewer.id) }
}

// Отметить уведомления прочитанными: ids — конкретные, пусто — все
export function markNotificationsRead(viewer, ids = null) {
  requireViewer(viewer)

  const now = new Date().toISOString()
  const list = Array.isArray(ids) ? ids.map((id) => String(id)).filter(Boolean) : []
  const condition = list.length
    ? and(eq(notificationsTable.userId, viewer.id), inArray(notificationsTable.id, list))
    : eq(notificationsTable.userId, viewer.id)

  db.update(notificationsTable)
    .set({ readAt: now })
    .where(and(condition, isNull(notificationsTable.readAt)))
    .run()

  return { ok: true, unread: unreadNotificationsCount(viewer.id) }
}

