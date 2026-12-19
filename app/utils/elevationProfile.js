// Профиль высоты трека по тем же точкам, что пришли на карту.
// Считается без DOM и без Leaflet, поэтому модуль годится и для серверного рендера:
// на вход подаются сегменты [lon, lat, ele], на выходе — готовые точки для графика.
// Библиотек для графиков не нужно: SVG рисует app/components/ElevationProfile.vue.

// Относительный путь: модуль импортируют и обычные Node-тесты, где алиас #shared
// из Nuxt не разрешается
import { DIFFICULTY_SLOPE } from '../../shared/utils/trackDifficulty.js'

// Радиус Земли в километрах — как в app/utils/gpx.js: длина в списке и на графике
// должна считаться одинаково
const EARTH_RADIUS_KM = 6371.0088

// Сколько точек оставляем на графике: 400 хватает, чтобы линия была плавной,
// а на экране точки всё равно не различить
export const MAX_PROFILE_POINTS = 400
// Окно скользящего среднего: высотомер шумит на каждом метре, и без сглаживания
// линия выглядит «пилой»
export const SMOOTH_WINDOW = 5
// Скачки меньше этого значения не считаем ни набором, ни спуском
export const ELEVATION_NOISE_M = 3
// Доля точек с высотой, ниже которой профиль не строим: «высоты нет у большинства»
const MIN_ELEVATION_RATIO = 0.5

function toRadians(degrees) {
  return (degrees * Math.PI) / 180
}

// Расстояние между двумя точками [lon, lat] по формуле гаверсинусов
function segmentDistanceKm([lon1, lat1], [lon2, lat2]) {
  const dLat = toRadians(lat2 - lat1)
  const dLon = toRadians(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)))
}

// Точки всех сегментов подряд: расстояние от старта накопительное (разрыв между
// сегментами не досчитываем — как и при подсчёте длины трека в gpx.js)
function collectSeries(segments) {
  const series = []
  let distanceKm = 0
  let withElevation = 0
  const list = Array.isArray(segments) ? segments : []

  for (let segmentIndex = 0; segmentIndex < list.length; segmentIndex++) {
    const segment = list[segmentIndex]
    if (!Array.isArray(segment)) continue

    for (let i = 0; i < segment.length; i++) {
      const point = segment[i]
      if (!Array.isArray(point) || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue

      if (i > 0) distanceKm += segmentDistanceKm(segment[i - 1], point)

      const elevation = Number.isFinite(point[2]) ? point[2] : null
      if (elevation !== null) withElevation += 1

      series.push({
        distanceKm,
        elevationM: elevation,
        lat: point[1],
        lon: point[0],
        segmentIndex
      })
    }
  }

  return { series, withElevation }
}

// Пропуски в высоте заполняем соседними значениями: если высота есть у большинства
// точек, то редкие дырки в GPX не должны рвать линию на графике
function fillElevations(series) {
  const filled = series.map((point) => ({ ...point }))

  let previous = null
  for (const point of filled) {
    if (point.elevationM !== null) previous = point.elevationM
    else if (previous !== null) point.elevationM = previous
  }

  // Ведущие пропуски остались без значения — берём первое известное
  let next = null
  for (let i = filled.length - 1; i >= 0; i--) {
    if (filled[i].elevationM !== null) next = filled[i].elevationM
    else filled[i].elevationM = next
  }

  return filled
}

// Скользящее среднее по окну: у краёв окно сужается, поэтому первая и последняя
// точки остаются на своих местах
export function smoothElevations(series, window = SMOOTH_WINDOW) {
  const half = Math.floor(window / 2)

  return series.map((point, index) => {
    if (point.elevationM === null) return point

    let sum = 0
    let count = 0

    for (let i = index - half; i <= index + half; i++) {
      const neighbor = series[i]
      if (!neighbor || neighbor.elevationM === null) continue

      sum += neighbor.elevationM
      count += 1
    }

    return { ...point, elevationM: sum / count }
  })
}

// Равномерная выборка по дистанции: на графике точки должны стоять через равные
// расстояния, а не через равные индексы (треки пишут точки и по метру, и по 100 м)
export function sampleByDistance(series, maxPoints = MAX_PROFILE_POINTS) {
  if (series.length <= maxPoints) return series

  const last = series[series.length - 1]
  const totalKm = last.distanceKm

  // Длина нулевая (точки стоят на месте) — делить по дистанции нечего
  if (!(totalKm > 0)) return sampleEvenly(series, maxPoints)

  const step = totalKm / (maxPoints - 1)
  const sampled = []
  let cursor = 0

  for (let i = 0; i < maxPoints; i++) {
    // Последнюю точку берём ровно последнюю: округление шага не должно её отрезать
    const target = i === maxPoints - 1 ? totalKm : i * step

    while (cursor < series.length - 1 && series[cursor + 1].distanceKm < target) cursor += 1

    // Из двух соседних точек берём ту, что ближе к целевой дистанции
    const current = series[cursor]
    const next = series[cursor + 1]
    const point =
      next && Math.abs(next.distanceKm - target) < Math.abs(current.distanceKm - target)
        ? next
        : current

    if (sampled[sampled.length - 1] !== point) sampled.push(point)
  }

  if (sampled[sampled.length - 1] !== last) sampled.push(last)

  return sampled
}

// Запасной вариант — равномерно по индексам: первая и последняя точки те же
function sampleEvenly(series, maxPoints) {
  const step = (series.length - 1) / (maxPoints - 1)
  const picked = []

  for (let i = 0; i < maxPoints; i++) {
    const point = series[Math.round(i * step)]
    if (picked[picked.length - 1] !== point) picked.push(point)
  }

  return picked
}

// Итоги по сглаженным высотам: набор и спуск считаем по «ступенькам», а не по каждой
// паре точек, иначе шум высотомера накрутит лишние сотни метров
export function elevationStats(points, noiseM = ELEVATION_NOISE_M) {
  let ascentM = 0
  let descentM = 0
  let maxM = null
  let minM = null
  let reference = null

  for (const point of points) {
    const elevation = point.elevationM
    if (!Number.isFinite(elevation)) continue

    if (maxM === null || elevation > maxM) maxM = elevation
    if (minM === null || elevation < minM) minM = elevation

    if (reference === null) {
      reference = elevation

      continue
    }

    const diff = elevation - reference

    if (diff >= noiseM) {
      ascentM += diff
      reference = elevation
    } else if (diff <= -noiseM) {
      descentM -= diff
      reference = elevation
    }
  }

  return { ascentM, descentM, maxM, minM }
}

// Участки профиля, где уклон круче порога сложности. Окно и порог берём из
// общего DIFFICULTY_SLOPE, чтобы подсветка не расходилась с серверным баллом.
// Возвращаем непрерывные цепочки точек профиля — по ним рисуется цветная линия
export function steepProfileRuns(points, options = {}) {
  const {
    steepSlopePct = DIFFICULTY_SLOPE.steepPct,
    maxWindowM = DIFFICULTY_SLOPE.windowM,
    minWindowM = DIFFICULTY_SLOPE.minWindowM
  } = options
  const runs = []

  if (!Array.isArray(points) || points.length < 2) return runs

  const segmentOf = (point) => point?.segmentIndex ?? 0
  let current = null

  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1]
    const end = points[i]

    if (
      !Number.isFinite(previous?.elevationM) ||
      !Number.isFinite(end?.elevationM) ||
      segmentOf(previous) !== segmentOf(end)
    ) {
      current = null
      continue
    }

    // Самая дальняя точка в пределах окна, но не дальше разрыва сегмента —
    // тот же принцип, что в server/utils/trackDifficulty.js
    const endDistanceM = end.distanceKm * 1000
    let startIndex = i - 1

    while (
      startIndex > 0 &&
      segmentOf(points[startIndex - 1]) === segmentOf(end) &&
      endDistanceM - points[startIndex - 1].distanceKm * 1000 <= maxWindowM
    ) {
      startIndex -= 1
    }

    const windowM = endDistanceM - points[startIndex].distanceKm * 1000
    if (!(windowM >= minWindowM)) {
      current = null
      continue
    }

    const slopePct = ((end.elevationM - points[startIndex].elevationM) / windowM) * 100

    if (Math.abs(slopePct) > steepSlopePct) {
      if (!current) {
        current = [previous]
        runs.push(current)
      }
      current.push(end)
    } else {
      current = null
    }
  }

  return runs
}

// Профиль высоты целиком: available: false — высоты нет у большинства точек,
// и строить график не по чему
export function buildElevationProfile(segments, options = {}) {
  const {
    maxPoints = MAX_PROFILE_POINTS,
    smoothWindow = SMOOTH_WINDOW,
    noiseM = ELEVATION_NOISE_M,
    minElevationRatio = MIN_ELEVATION_RATIO
  } = options

  const empty = { available: false, points: [], totalKm: 0, stats: null }
  const { series, withElevation } = collectSeries(segments)

  if (!series.length || !withElevation) return empty
  if (withElevation < series.length * minElevationRatio) return empty

  const smoothed = smoothElevations(fillElevations(series), smoothWindow)
  const points = sampleByDistance(smoothed, maxPoints)

  return {
    available: true,
    points,
    totalKm: points[points.length - 1].distanceKm,
    // Итоги считаем по всем сглаженным точкам, а не по прореженным для графика:
    // короткие подъёмы между точками выборки иначе потеряются
    stats: elevationStats(smoothed, noiseM)
  }
}
