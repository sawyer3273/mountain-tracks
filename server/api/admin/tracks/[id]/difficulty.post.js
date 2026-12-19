import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../../../utils/apiResponse'
import { requireAdmin } from '../../../../utils/adminApi'
import { recalculateTrackDifficulty } from '../../../../utils/trackDifficultyBackfill'

// Пересчёт сложности одного трека админом. Автор оценку не правит вручную:
// сервер всегда считает её заново по GPX. Трек ищется по id без привязки к владельцу,
// потому что действие административное
export default defineEventHandler(async (event) => {
  const { error } = await requireAdmin(event)
  if (error) return error

  const outcome = await recalculateTrackDifficulty(getRouterParam(event, 'id'))
  if (!outcome) return fail(event, 404, 'Трек не найден')

  return {
    ok: true,
    trackId: outcome.id,
    status: outcome.status,
    updated: outcome.updated === true,
    reason: outcome.reason ?? null,
    difficulty: outcome.result
      ? {
          status: outcome.result.status,
          score: outcome.result.difficultyScore,
          level: outcome.result.difficultyLevel,
          distanceKm: outcome.result.distanceKm,
          ascentM: outcome.result.ascentM,
          descentM: outcome.result.descentM,
          maxElevationM: outcome.result.maxElevationM,
          minElevationM: outcome.result.minElevationM,
          maxSlopePct: outcome.result.maxSlopePct,
          steepSharePct: outcome.result.steepSharePct,
          estimatedTimeH: outcome.result.estimatedTimeH,
          version: outcome.result.difficultyVersion
        }
      : null
  }
})
