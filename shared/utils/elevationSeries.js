// Общая серия профиля высоты: расстояние от старта, высота и координаты каждой
// точки трека после заполнения пропусков и сглаживания. По этой же серии идёт
// график профиля (app/utils/elevationProfile.js) и поиск вершин и перевалов
// (shared/utils/summits.js), поэтому метки на графике не расходятся с линией.
// Чистые функции без DOM, базы и сети: годятся и на сервере, и в браузере.

// Радиус Земли в километрах — как в app/utils/gpx.js: длина в списке и на графике
// должна считаться одинаково
const EARTH_RADIUS_KM = 6371.0088

// Окно скользящего среднего: высотомер шумит на каждом метре, и без сглаживания
// линия выглядит «пилой»
export const SMOOTH_WINDOW = 5
// Скачки меньше этого значения не считаем ни набором, ни спуском
export const ELEVATION_NOISE_M = 3
// Доля точек с высотой, ниже которой профиль не строим: «высоты нет у большинства»
export const MIN_ELEVATION_RATIO = 0.5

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
export function collectSeries(segments) {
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
export function fillElevations(series) {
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

// Готовая серия профиля: available: false, если высоты нет у большинства точек.
// Сглаживание идёт по всей серии, а не по прореженной выборке для графика
export function buildProfileSeries(segments, options = {}) {
  const {
    smoothWindow = SMOOTH_WINDOW,
    minElevationRatio = MIN_ELEVATION_RATIO
  } = options

  const { series, withElevation } = collectSeries(segments)

  if (!series.length || !withElevation) return { available: false, series: [], withElevation: 0 }
  if (withElevation < series.length * minElevationRatio) {
    return { available: false, series: [], withElevation }
  }

  return {
    available: true,
    series: smoothElevations(fillElevations(series), smoothWindow),
    withElevation
  }
}
