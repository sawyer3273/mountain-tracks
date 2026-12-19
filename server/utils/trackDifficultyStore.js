import { assessGpxDifficulty, DIFFICULTY_CONFIG } from './trackDifficulty.js'

// Запись оценки сложности в колонки tracks. Ошибка расчёта не должна ломать
// загрузку трека: в базу попадёт статус error, а автор увидит «не удалось
// посчитать». Старые треки до бэкфилла остаются со status = null.

const DIFFICULTY_COLUMN_KEYS = [
  'difficultyStatus',
  'difficultyScore',
  'difficultyLevel',
  'maxElevationM',
  'minElevationM',
  'avgSlopePct',
  'maxSlopePct',
  'steepSharePct',
  'steepShare35Pct',
  'steepDescentSharePct',
  'estimatedTimeH',
  'difficultyVersion',
  'difficultyUpdatedAt'
]

export function emptyDifficultyColumns(status = null, updatedAt = null, version = DIFFICULTY_CONFIG.version) {
  return {
    difficultyStatus: status,
    difficultyScore: null,
    difficultyLevel: null,
    maxElevationM: null,
    minElevationM: null,
    avgSlopePct: null,
    maxSlopePct: null,
    steepSharePct: null,
    steepShare35Pct: null,
    steepDescentSharePct: null,
    estimatedTimeH: null,
    difficultyVersion: version,
    difficultyUpdatedAt: updatedAt
  }
}

// Колонки из результата assessTrackDifficulty. Для статусов без оценки
// (нет высоты, короткий, плоский) метрики не сохраняем — UI покажет причину
export function difficultyColumnsFromResult(result, updatedAt = new Date().toISOString()) {
  if (!result || result.status !== 'ok') {
    return emptyDifficultyColumns(result?.status ?? 'error', updatedAt, result?.difficultyVersion)
  }

  return {
    difficultyStatus: 'ok',
    difficultyScore: result.difficultyScore,
    difficultyLevel: result.difficultyLevel,
    maxElevationM: result.maxElevationM,
    minElevationM: result.minElevationM,
    avgSlopePct: result.avgSlopePct,
    maxSlopePct: result.maxSlopePct,
    steepSharePct: result.steepSharePct,
    steepShare35Pct: result.steepShare35Pct,
    steepDescentSharePct: result.steepDescentSharePct,
    estimatedTimeH: result.estimatedTimeH,
    difficultyVersion: result.difficultyVersion ?? DIFFICULTY_CONFIG.version,
    difficultyUpdatedAt: updatedAt
  }
}

export function difficultyErrorColumns(updatedAt = new Date().toISOString()) {
  return emptyDifficultyColumns('error', updatedAt)
}

// Результат + колонки: бэкфиллу нужен статус и причина, остальным достаточно колонок
export function buildDifficultyColumns(gpx, { now = () => new Date().toISOString() } = {}) {
  const updatedAt = now()

  try {
    const result = assessGpxDifficulty(gpx)

    return {
      result,
      status: result.status,
      columns: difficultyColumnsFromResult(result, updatedAt)
    }
  } catch (error) {
    return {
      result: null,
      status: 'error',
      error,
      columns: difficultyErrorColumns(updatedAt)
    }
  }
}

export function difficultyColumnsFromGpx(gpx) {
  return buildDifficultyColumns(gpx).columns
}

export function difficultyColumnKeys() {
  return [...DIFFICULTY_COLUMN_KEYS]
}
