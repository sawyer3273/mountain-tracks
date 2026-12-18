import { and, eq } from 'drizzle-orm'
import { TRACK_PUBLIC, normalizeTrackVisibility } from '#shared/utils/trackVisibility'
import { db, trackParticipants as trackParticipantsTable } from './db'
import { isAdminUser } from './admins'

// Единое правило доступа к треку на публичной странице и в старых просмотровых
// эндпоинтах: public — всем, private и hidden — владельцу, админу и подтверждённому
// участнику. Остальным отвечаем 404, чтобы не раскрывать существование трека.

export function participantStatusOf(trackId, userId) {
  if (!userId) return null

  const row = db
    .select({ status: trackParticipantsTable.status })
    .from(trackParticipantsTable)
    .where(
      and(
        eq(trackParticipantsTable.trackId, String(trackId ?? '')),
        eq(trackParticipantsTable.userId, String(userId))
      )
    )
    .get()

  return row?.status ?? null
}

export function trackAccess(track, viewer = null) {
  const isPublic = normalizeTrackVisibility(track?.visibility) === TRACK_PUBLIC
  const viewerId = viewer?.id ?? null
  const isOwner = Boolean(viewerId && viewerId === track.ownerId)
  const isAdmin = Boolean(viewer && isAdminUser(viewer))
  const participationStatus = participantStatusOf(track.id, viewerId)
  const isParticipant = participationStatus === 'approved'

  return {
    allowed: isPublic || isOwner || isAdmin || isParticipant,
    isPublic,
    isOwner,
    isAdmin,
    isParticipant,
    participationStatus
  }
}
