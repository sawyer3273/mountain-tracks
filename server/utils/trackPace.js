import { distanceOfPoints, withSmoothedElevation } from '#shared/utils/trackTerrain'
import { SPEED_BINS, speedBinKey } from '#shared/utils/trackCompare'
import { parseGpxTrack } from './gpxPoints.js'
import { movingSteps } from './trackMetrics.js'

// Скорость по километрам и распределение скоростей для сравнения треков.
// Считает сервер по полному GPX: правила движения (0,5 км/ч, пауза 5 минут) —
// те же, что в карточке трека (movingSteps из trackMetrics.js), поэтому время
// в движении сходится с метаданными трека. Клиент получает готовые числа.

// Последний неполный километр в «лучшие» не попадает: его средняя скорость
// завышена коротким остатком
const COMPLETE_KM_TOLERANCE_M = 10
export const BEST_KM_COUNT = 3

function roundTo(value, digits = 1) {
  const number = Number(value)
  if (!Number.isFinite(number)) return null

  const factor = 10 ** digits

  return Math.round(number * factor) / factor
}

function emptyPace(reason) {
  return {
    available: false,
    reason,
    movingSeconds: 0,
    movingMeters: 0,
    movingKm: 0,
    avgSpeedKmh: null,
    splits: [],
    bestKms: [],
    speedBins: { bins: [], totalMeters: 0 }
  }
}

export function computeTrackPace(gpx) {
  const segments = parseGpxTrack(gpx).map(withSmoothedElevation)
  const totalM = segments.reduce((sum, points) => sum + distanceOfPoints(points), 0)

  if (!(totalM > 0)) return emptyPace('no_points')

  const kmCount = Math.max(1, Math.ceil(totalM / 1000))
  const splits = Array.from({ length: kmCount }, (_, index) => ({
    km: index + 1,
    lengthM: Math.min(totalM, (index + 1) * 1000) - index * 1000,
    movingMeters: 0,
    movingSeconds: 0
  }))
  const binMeters = new Map(SPEED_BINS.map((bin) => [bin.key, 0]))

  let movingSeconds = 0
  let movingMeters = 0

  for (const step of movingSteps(segments)) {
    const binKey = speedBinKey((step.meters / step.seconds) * 3.6)
    if (binKey) binMeters.set(binKey, (binMeters.get(binKey) ?? 0) + step.meters)

    movingSeconds += step.seconds
    movingMeters += step.meters

    // Участок движения может пересекать границу километра: делим его
    // пропорционально пройденному расстоянию
    let position = step.distanceM - step.meters
    const endPosition = step.distanceM

    while (endPosition - position > 1e-6) {
      const index = Math.min(kmCount - 1, Math.max(0, Math.floor(position / 1000)))
      const boundary = Math.min(endPosition, (index + 1) * 1000)
      const portion = boundary - position
      if (!(portion > 0)) break

      splits[index].movingMeters += portion
      splits[index].movingSeconds += step.seconds * (portion / step.meters)
      position = boundary
    }
  }

  // Отметки времени есть, но движения не нашлось (например, одни паузы) —
  // это не то же самое, что GPX без <time>: причину показываем на странице
  if (!(movingSeconds > 0) || !(movingMeters > 0)) {
    const hasTime = segments.some((points) => points.some((point) => point.time !== null))

    return emptyPace(hasTime ? 'no_moving' : 'no_time')
  }

  const splitRows = splits.map((split) => ({
    km: split.km,
    lengthM: Math.round(split.lengthM),
    movingSeconds: Math.round(split.movingSeconds),
    speedKmh:
      split.movingSeconds > 0
        ? roundTo((split.movingMeters / split.movingSeconds) * 3.6, 1)
        : null,
    isPartial: split.lengthM < 1000 - COMPLETE_KM_TOLERANCE_M
  }))

  const bestKms = splitRows
    .filter((split) => !split.isPartial && split.speedKmh !== null && split.movingSeconds > 0)
    .sort((a, b) => b.speedKmh - a.speedKmh || a.km - b.km)
    .slice(0, BEST_KM_COUNT)
    .map((split) => split.km)

  return {
    available: true,
    reason: 'ok',
    movingSeconds: Math.round(movingSeconds),
    movingMeters: Math.round(movingMeters),
    movingKm: roundTo(movingMeters / 1000, 2) ?? 0,
    avgSpeedKmh: roundTo((movingMeters / movingSeconds) * 3.6, 1),
    splits: splitRows,
    bestKms,
    speedBins: {
      totalMeters: Math.round(movingMeters),
      bins: SPEED_BINS.map((bin) => {
        const meters = binMeters.get(bin.key) ?? 0

        return {
          key: bin.key,
          distanceKm: roundTo(meters / 1000, 2) ?? 0,
          sharePct: roundTo((meters / movingMeters) * 100, 1) ?? 0
        }
      })
    }
  }
}
