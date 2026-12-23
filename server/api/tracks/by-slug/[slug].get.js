import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../utils/apiResponse'
import { findUserById } from '../../../utils/db'
import { parseGpxPoints, pointStepForGpx } from '../../../utils/gpxPoints'
import { listTrackPhotos } from '../../../utils/photos'
import { publicUserProfileFields } from '../../../utils/profilePublic'
import { getSessionUser } from '../../../utils/session'
import { trackAccess } from '../../../utils/trackAccess'
import {
  findTrackByPublicId,
  findTrackBySlug,
  findTrackBySlugHistory
} from '../../../utils/trackSlug'
import { get as getTrack, findTrackById } from '../../../utils/trackStorage'
import { listTrackSummits } from '../../../utils/trackSummits'

// Публичная страница трека: /track/<slug>. Старый slug и старый адрес с uuid
// отвечают redirectTo — страница сделает 301 на текущий адрес. Закрытый трек
// посторонним не раскрываем: 404, как будто его нет
export default defineEventHandler(async (event) => {
  const raw = String(getRouterParam(event, 'slug') ?? '').trim()

  if (!raw) return fail(event, 404, 'Трек не найден')

  try {
    const viewer = await getSessionUser(event)
    const liveRow = findTrackBySlug(raw)
    const historyRow = liveRow ? null : findTrackBySlugHistory(raw)
    const idRow = liveRow || historyRow ? null : findTrackByPublicId(raw)
    const sourceRow = liveRow || historyRow || idRow

    if (!sourceRow) return fail(event, 404, 'Трек не найден')

    const track = findTrackById(sourceRow.id)
    if (!track) return fail(event, 404, 'Трек не найден')

    const access = trackAccess(track, viewer)
    if (!access.allowed) return fail(event, 404, 'Трек не найден')

    const canonicalSlug = track.slug
    if (!canonicalSlug) return fail(event, 404, 'Трек не найден')

    // Живой адрес в другом регистре, старый slug или uuid — приводим к одному
    if (!liveRow || raw !== canonicalSlug) {
      return { ok: true, redirectTo: `/track/${canonicalSlug}` }
    }

    const owner = findUserById(track.ownerId)
    if (!owner) return fail(event, 404, 'Трек не найден')

    const found = await getTrack(track.ownerId, track.id)
    if (!found) return fail(event, 404, 'Трек не найден')

    const step = pointStepForGpx(found.gpx, useRuntimeConfig(event).public.trackPointStep)
    const segments = parseGpxPoints(found.gpx, step)
    const meta = found.meta

    return {
      ok: true,
      canonicalPath: `/track/${canonicalSlug}`,
      track: {
        id: meta.id,
        slug: canonicalSlug,
        name: meta.name,
        description: meta.description ?? null,
        ownerId: track.ownerId,
        owner: publicUserProfileFields(owner),
        startedAt: meta.startedAt,
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt,
        dateSource: meta.dateSource,
        visibility: meta.visibility,
        distanceKm: meta.distanceKm,
        ascentM: meta.ascentM,
        descentM: meta.descentM,
        movingTimeMin: meta.movingTimeMin,
        kcal: meta.kcal,
        timeEstimated: meta.timeEstimated === true,
        // Оценка сложности по профилю (server/utils/trackDifficulty.js)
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
        difficultyVersion: meta.difficultyVersion ?? null,
        difficultyUpdatedAt: meta.difficultyUpdatedAt ?? null,
        difficultyBreakdown: meta.difficultyBreakdown ?? null,
        coverPhotoId: meta.coverPhotoId ?? null,
        // Обратный путь добавлен админом (в интерфейсе трек не отличается от обычного)
        reverseAppended: meta.reverseAppended === true,
        reverseAppendedAt: meta.reverseAppendedAt ?? null
      },
      segments,
      photos: listTrackPhotos(meta.id, track.ownerId),
      // Вершины рядом с треком: готовый список из базы, считает сервер при
      // загрузке трека и правке его точек (server/utils/trackSummits.js)
      summits: listTrackSummits(meta.id),
      viewer: {
        isOwner: access.isOwner,
        isAdmin: access.isAdmin,
        isParticipant: access.isParticipant,
        participationStatus: access.participationStatus
      },
      isPublic: access.isPublic
    }
  } catch (error) {
    return failFromError(event, error, 'Не удалось открыть трек')
  }
})
