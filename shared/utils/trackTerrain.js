// Общая обработка рельефа трека для метрик, оценки сложности и клиентской
// аналитики. Здесь только чистые функции без базы и файлов: длина по
// гаверсинусам, отбрасывание скачков высоты, сглаживание скользящим средним и
// подсчёт набора/сброса с гистерезисом. Ими пользуются trackMetrics (карточка
// трека), trackDifficulty (сложность) и shared/utils/trackAnalytics.js (графики
// на странице трека), чтобы формулы не расходились.

export const TRACK_EARTH_RADIUS_M = 6371008.8

// Скользящее среднее по 5 точкам: высотомер шумит, и без сглаживания набор
// высоты на ровной тропе вырастает в разы
export const ELEVATION_WINDOW = 5
// Перепад меньше 3 м после сглаживания — шум высотомера
export const ELEVATION_NOISE_M = 3
// Скачок высоты больше 50 м между соседними точками считаем выбросом:
// его высота не участвует в расчёте, а геометрия точки сохраняется.
// Исключение — редкие точки: 50 м на 250+ м пути это обычный уклон, а не
// сбой высотомера (иначе один пропуск в GPX обнулил бы весь дальнейший профиль)
export const ELEVATION_OUTLIER_M = 50
export const ELEVATION_OUTLIER_MAX_DISTANCE_M = 250

function toRadians(degrees) {
  return (degrees * Math.PI) / 180
}

// Расстояние между точками по формуле гаверсинусов, в метрах. Имя отличается от
// photoGeo.haversineMeters: Nitro автоподключает оба модуля, и одинаковые имена
// давали предупреждение о дублирующемся импорте
export function haversineTerrainMeters(a, b) {
  const dLat = toRadians(b.lat - a.lat)
  const dLon = toRadians(b.lon - a.lon)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLon / 2) ** 2

  return 2 * TRACK_EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

// Выбросы высоты: если точка прыгает больше чем на 50 м относительно последней
// принятой высоты, её высоту считаем недостоверной (null), но саму точку не
// выбрасываем — иначе поедет длина трека. Расстояние и координаты не меняются
export function rejectElevationOutliers(
  points,
  maxJumpM = ELEVATION_OUTLIER_M,
  maxJumpDistanceM = ELEVATION_OUTLIER_MAX_DISTANCE_M
) {
  let reference = null
  let previous = null

  return points.map((point) => {
    if (!Number.isFinite(point.ele)) {
      previous = point

      return point
    }

    const stepM = previous ? haversineTerrainMeters(previous, point) : 0
    previous = point

    if (reference === null) {
      reference = point.ele

      return point
    }

    // Скачок на плотном участке — выброс высотомера. На большом разрыве
    // между точками это нормальный набор/сброс, его принимаем
    if (Math.abs(point.ele - reference) > maxJumpM && stepM < maxJumpDistanceM) {
      return { ...point, ele: null }
    }

    reference = point.ele

    return point
  })
}

// Скользящее среднее по 5 точкам. Точки без высоты остаются без высоты и в
// соседние окна не попадают — иначе сглаживание «придумало» бы высоту
export function smoothElevations(elevations, window = ELEVATION_WINDOW) {
  const half = Math.floor(window / 2)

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

// Точки сегмента с высотой после отбрасывания выбросов и сглаживания
export function withSmoothedElevation(points) {
  const cleaned = rejectElevationOutliers(points)
  const smoothed = smoothElevations(cleaned.map((point) => point.ele))

  return cleaned.map((point, index) => ({ ...point, smoothEle: smoothed[index] }))
}

// Длина сегмента по всем точкам, независимо от того, есть ли у них высота
export function distanceOfPoints(points) {
  let meters = 0

  for (let i = 1; i < points.length; i++) {
    meters += haversineTerrainMeters(points[i - 1], points[i])
  }

  return meters
}

// Набор высоты: сумма положительных приращений после сглаживания
export function ascentOfPoints(points) {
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
export function descentOfPoints(points) {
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

// Минимум и максимум по сглаженной высоте: выбросы уже отброшены, поэтому
// «пик» от скачка GPS не попадёт в максимум трека
export function elevationRangeOfPoints(points) {
  let min = null
  let max = null
  let count = 0

  for (const point of points) {
    if (!Number.isFinite(point.smoothEle)) continue

    count += 1
    if (min === null || point.smoothEle < min) min = point.smoothEle
    if (max === null || point.smoothEle > max) max = point.smoothEle
  }

  return { min, max, count }
}
