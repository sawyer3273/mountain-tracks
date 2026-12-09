import {
  RESTING_VO2,
  estimateCalories,
  gradeRatio,
  kcalPerMinute,
  naismithMinutes,
  roundKcal,
  walkingVo2
} from '#shared/utils/trackCalories'
import { parseGpxTrack } from './gpxPoints'

// Метрики трека считает сервер при загрузке: клиенту верить нельзя, а карточка
// трека должна показывать одинаковые числа на любом устройстве.

// Сглаживание высот скользящим средним: высотомер шумит, и без него набор
// высоты на ровной тропе вырастает в разы
const ELEVATION_WINDOW = 5
// Перепад меньше 3 м после сглаживания — шум высотомера
const ELEVATION_NOISE_M = 3
// Медленнее 0.5 км/ч точку считаем стоянием на месте
const MIN_MOVING_SPEED_KMH = 0.5
// Интервал длиннее 5 минут — пауза (привал, обед, ночёвка), в движение не идёт
const MAX_PAUSE_SECONDS = 5 * 60

const EARTH_RADIUS_M = 6371008.8

function toRadians(degrees) {
  return (degrees * Math.PI) / 180
}

// Расстояние между точками по формуле гаверсинусов, в метрах
function haversineMeters(a, b) {
  const dLat = toRadians(b.lat - a.lat)
  const dLon = toRadians(b.lon - a.lon)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLon / 2) ** 2

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

// Скользящее среднее по 5 точкам. Точки без высоты остаются без высоты и в
// соседние окна не попадают — иначе сглаживание «придумало» бы высоту
function smoothElevations(elevations) {
  const half = Math.floor(ELEVATION_WINDOW / 2)

  return elevations.map((value, index) => {
    if (!Number.isFinite(value)) return null

    const from = Math.max(0, index - half)
    const to = Math.min(elevations.length - 1, index + half)
    let sum = 0
    let count = 0

    for (let i = from; i <= to; i++) {
      if (!Number.isFinite(elevations[i])) continue

      sum += elevations[i]
      count += 1
    }

    return count ? sum / count : null
  })
}

// Точки сегмента с высотой после сглаживания: по ней считаются набор высоты
// и уклоны участков
function withSmoothedElevation(points) {
  const smoothed = smoothElevations(points.map((point) => point.ele))

  return points.map((point, index) => ({ ...point, smoothEle: smoothed[index] }))
}

// Набор высоты: сумма положительных приращений после сглаживания
function ascentOfPoints(points) {
  let ascentM = 0
  let reference = null

  for (const point of points) {
    if (!Number.isFinite(point.smoothEle)) continue

    if (reference === null) {
      reference = point.smoothEle
      continue
    }

    const diff = point.smoothEle - reference

    if (diff >= ELEVATION_NOISE_M) {
      ascentM += diff
      reference = point.smoothEle
    } else if (diff <= -ELEVATION_NOISE_M) {
      reference = point.smoothEle
    }
  }

  return ascentM
}

// Сброс высоты: сумма отрицательных приращений по модулю. Считаем симметрично
// набору, чтобы у одного перевала подъём и спуск выглядели согласованно
function descentOfPoints(points) {
  let descentM = 0
  let reference = null

  for (const point of points) {
    if (!Number.isFinite(point.smoothEle)) continue

    if (reference === null) {
      reference = point.smoothEle
      continue
    }

    const diff = point.smoothEle - reference

    if (diff >= ELEVATION_NOISE_M) {
      reference = point.smoothEle
    } else if (diff <= -ELEVATION_NOISE_M) {
      descentM += -diff
      reference = point.smoothEle
    }
  }

  return descentM
}

function distanceOfPoints(points) {
  let meters = 0

  for (let i = 1; i < points.length; i++) {
    meters += haversineMeters(points[i - 1], points[i])
  }

  return meters
}

// Участки, которые считаются движением: у обеих точек есть время, интервал не
// длиннее 5 минут и скорость выше 0.5 км/ч
function* movingSteps(segments) {
  for (const points of segments) {
    for (let i = 1; i < points.length; i++) {
      const previous = points[i - 1]
      const next = points[i]

      if (previous.time === null || next.time === null) continue

      const seconds = (next.time - previous.time) / 1000
      if (!(seconds > 0) || seconds > MAX_PAUSE_SECONDS) continue

      const meters = haversineMeters(previous, next)
      if ((meters / seconds) * 3.6 <= MIN_MOVING_SPEED_KMH) continue

      const elevationKnown =
        Number.isFinite(previous.smoothEle) && Number.isFinite(next.smoothEle)

      yield {
        meters,
        seconds,
        dEleM: elevationKnown ? next.smoothEle - previous.smoothEle : Number.NaN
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
