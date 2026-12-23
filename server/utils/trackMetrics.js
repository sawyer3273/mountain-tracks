import {
  RESTING_VO2,
  estimateCalories,
  gradeRatio,
  kcalPerMinute,
  naismithMinutes,
  roundKcal,
  walkingVo2
} from '#shared/utils/trackCalories'
import { parseGpxTrack } from './gpxPoints.js'
import {
  ascentOfPoints,
  descentOfPoints,
  distanceOfPoints,
  haversineTerrainMeters,
  withSmoothedElevation
} from '#shared/utils/trackTerrain'

// Метрики трека считает сервер при загрузке: клиенту верить нельзя, а карточка
// трека должна показывать одинаковые числа на любом устройстве.
// Длина, сглаживание высоты, отбрасывание выбросов и набор/сброс лежат в
// shared/utils/trackTerrain.js — ими же пользуются оценка сложности трека и
// клиентская аналитика.

// Медленнее 0.5 км/ч точку считаем стоянием на месте
export const MIN_MOVING_SPEED_KMH = 0.5
// Интервал длиннее 5 минут — пауза (привал, обед, ночёвка), в движение не идёт
export const MAX_PAUSE_SECONDS = 5 * 60

// Участки, которые считаются движением: у обеих точек есть время, интервал не
// длиннее 5 минут и скорость выше 0.5 км/ч. distanceM — расстояние от старта
// трека до конца участка (вместе с паузами и отрезками без времени): по нему
// server/utils/trackPace.js раскладывает движение по километрам
export function* movingSteps(segments) {
  let distanceM = 0

  for (const points of segments) {
    for (let i = 1; i < points.length; i++) {
      const previous = points[i - 1]
      const next = points[i]
      const meters = haversineTerrainMeters(previous, next)
      distanceM += meters

      if (previous.time === null || next.time === null) continue

      const seconds = (next.time - previous.time) / 1000
      if (!(seconds > 0) || seconds > MAX_PAUSE_SECONDS) continue

      if ((meters / seconds) * 3.6 <= MIN_MOVING_SPEED_KMH) continue

      const elevationKnown =
        Number.isFinite(previous.smoothEle) && Number.isFinite(next.smoothEle)

      yield {
        meters,
        seconds,
        dEleM: elevationKnown ? next.smoothEle - previous.smoothEle : Number.NaN,
        distanceM
      }
    }
  }
}

// Время в движении: сумма интервалов, попавших в участки движения
function movingSecondsOf(segments) {
  let seconds = 0

  for (const step of movingSteps(segments)) {
    seconds += step.seconds
  }

  return seconds
}

// Калории по участкам между точками: у каждого участка своя скорость и свой
// уклон, поэтому подъёмы и ровные куски дают разный расход. Сумма участков и
// есть итоговая оценка
function caloriesBySteps(segments, weightKg) {
  let total = 0
  let resting = 0

  for (const step of movingSteps(segments)) {
    const minutes = step.seconds / 60
    const vo2 = walkingVo2(step.meters / minutes, gradeRatio(step.dEleM, step.meters))

    total += kcalPerMinute(vo2, weightKg) * minutes
    resting += kcalPerMinute(RESTING_VO2, weightKg) * minutes
  }

  return { total, active: Math.max(0, total - resting) }
}

function hasWeight(weightKg) {
  const weight = Number(weightKg)

  return Number.isFinite(weight) && weight > 0
}

// Метрики трека для карточки. Время в движении считаем по отметкам времени, а
// если их нет — по правилу Нейсмита и помечаем оценку флагом timeEstimated
export function computeTrackMetrics(gpx, weightKg = null) {
  const segments = parseGpxTrack(gpx).map(withSmoothedElevation)
  const distanceM = segments.reduce((sum, points) => sum + distanceOfPoints(points), 0)
  const ascentM = segments.reduce((sum, points) => sum + ascentOfPoints(points), 0)
  const descentM = segments.reduce((sum, points) => sum + descentOfPoints(points), 0)
  const movingSeconds = movingSecondsOf(segments)

  const distanceKm = Math.round(distanceM / 10) / 100
  const timeEstimated = !(movingSeconds > 0)
  const movingTimeMin = timeEstimated
    ? naismithMinutes({ distanceKm, ascentM })
    : movingSeconds / 60

  // Без времени в GPX калории считаем по средним значениям, с временем — по участкам
  let calories = null

  if (timeEstimated) {
    calories = estimateCalories({ distanceKm, ascentM, movingTimeMin, weightKg })
  } else if (hasWeight(weightKg)) {
    calories = caloriesBySteps(segments, weightKg)
  }

  return {
    distanceKm,
    ascentM: Math.round(ascentM),
    // Сброс высоты в API не отдаётся, но нужен карточкам будущих версий и статистике
    descentM: Math.round(descentM),
    movingTimeMin: Math.round(movingTimeMin),
    // В метаданных — «всего» (с обменом покоя) и «активные» без него
    kcal: calories ? roundKcal(calories.total) : null,
    kcalActive: calories ? roundKcal(calories.active) : null,
    timeEstimated
  }
}
