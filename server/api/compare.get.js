import { defineEventHandler, getQuery } from 'h3'
import { resolveCoverPhotoId } from '#shared/utils/trackCover'
import { fail, failFromError } from '../utils/apiResponse'
import { findUserById } from '../utils/db'
import { parseGpxPoints, pointStepForGpx } from '../utils/gpxPoints'
import { sendPayload } from '../utils/payloadResponse'
import { listTrackPhotos } from '../utils/photos'
import { publicUserProfileFields } from '../utils/profilePublic'
import { getSessionUser } from '../utils/session'
import { trackAccess } from '../utils/trackAccess'
import { computeTrackPace } from '../utils/trackPace'
import {
  findTrackByPublicId,
  findTrackBySlug,
  findTrackBySlugHistory
} from '../utils/trackSlug'
import { findTrackById, get as getTrack } from '../utils/trackStorage'

// Сравнение двух треков: /api/compare?a=<slug>&b=<slug>. Ссылкой может быть
// текущий slug, старый slug или uuid — правила доступа те же, что на странице
// трека: закрытый трек посторонним отвечает 404. Скорость по километрам сервер
// считает по полному GPX, клиенту остаются графики по прореженным точкам.
// Без b возвращаем только первый трек (b: null): страница предложит выбрать
// второй, не теряя уже выбранный первый.

function findTrackByRef(ref) {
  const raw = String(ref ?? '').trim()
  if (!raw) return null

  const liveRow = findTrackBySlug(raw)
  const historyRow = liveRow ? null : findTrackBySlugHistory(raw)
  const idRow = liveRow || historyRow ? null : findTrackByPublicId(raw)
  const row = liveRow || historyRow || idRow

  return row ? findTrackById(row.id) : null
}

async function loadSide(event, ref, viewer, label) {
  const missing = { error: `${label} не найден` }

  const track = findTrackByRef(ref)
  if (!track) return missing

  const access = trackAccess(track, viewer)
  if (!access.allowed) return missing

  const owner = findUserById(track.ownerId)
  if (!owner) return missing

  const found = await getTrack(track.ownerId, track.id)
  if (!found) return missing

  const step = pointStepForGpx(found.gpx, useRuntimeConfig(event).public.trackPointStep)
  const meta = found.meta
  const photos = listTrackPhotos(meta.id, track.ownerId)
  const coverId = resolveCoverPhotoId(photos, meta.coverPhotoId ?? null)
  const cover = photos.find((photo) => photo.id === coverId) ?? null

  return {
    isPublic: access.isPublic,
    side: {
      track: {
        id: meta.id,
        slug: meta.slug ?? null,
        name: meta.name,
        ownerId: track.ownerId,
        owner: publicUserProfileFields(owner),
        startedAt: meta.startedAt,
        createdAt: meta.createdAt,
        visibility: meta.visibility,
        distanceKm: meta.distanceKm,
        ascentM: meta.ascentM,
        descentM: meta.descentM,
        movingTimeMin: meta.movingTimeMin,
        kcal: meta.kcal,
        timeEstimated: meta.timeEstimated === true,
        difficultyStatus: meta.difficultyStatus ?? null,
        difficultyScore: meta.difficultyScore ?? null,
        difficultyLevel: meta.difficultyLevel ?? null,
        maxElevationM: meta.maxElevationM ?? null,
        minElevationM: meta.minElevationM ?? null,
        elevationRangeM: meta.elevationRangeM ?? null,
        avgSlopePct: meta.avgSlopePct ?? null,
        maxSlopePct: meta.maxSlopePct ?? null,
        steepSharePct: meta.steepSharePct ?? null,
        steepShare35Pct: meta.steepShare35Pct ?? null,
        steepDescentSharePct: meta.steepDescentSharePct ?? null,
        ascentPerKm: meta.ascentPerKm ?? null,
        estimatedTimeH: meta.estimatedTimeH ?? null,
        coverUrl: cover?.photoUrl ?? null,
        coverThumbUrl: cover?.thumbUrl ?? cover?.photoUrl ?? null,
        coverCaption: cover?.caption ?? null
      },
      segments: parseGpxPoints(found.gpx, step),
      pace: computeTrackPace(found.gpx)
    }
  }
}

export default defineEventHandler(async (event) => {
  try {
    const { a, b } = getQuery(event)
    const refA = typeof a === 'string' ? a.trim() : ''
    const refB = typeof b === 'string' ? b.trim() : ''

    if (!refA) return fail(event, 400, 'Укажите первый трек для сравнения')

    const viewer = await getSessionUser(event)

    const sideA = await loadSide(event, refA, viewer, 'Первый трек')
    if (sideA.error) return fail(event, 404, sideA.error)

    let sideB = null
    if (refB) {
      sideB = await loadSide(event, refB, viewer, 'Второй трек')
      if (sideB.error) return fail(event, 404, sideB.error)

      if (sideB.side.track.id === sideA.side.track.id) {
        return fail(event, 400, 'Выберите два разных трека')
      }
    }

    const isPublic = sideA.isPublic && sideB?.isPublic === true

    const payload = {
      ok: true,
      a: sideA.side,
      b: sideB ? sideB.side : null,
      isPublic,
      viewer: { isAuthenticated: Boolean(viewer) }
    }

    return sendPayload(event, {
      key: `compare:${sideA.side.track.id}:${sideB?.side.track.id ?? 'none'}:${viewer ? 'user' : 'guest'}`,
      text: JSON.stringify(payload),
      contentType: 'application/json; charset=utf-8',
      cacheControl: isPublic ? 'public, no-cache' : 'private, no-cache'
    })
  } catch (error) {
    return failFromError(event, error, 'Не удалось сравнить треки')
  }
})
