// Аналитика трека для клиентских графиков: чистые расчёты без DOM и Leaflet.
// Формулы рельефа и уклона те же, что у серверных метрик и оценки сложности
// (shared/utils/trackTerrain.js, DIFFICULTY_SLOPE), поэтому графики на странице
// трека не расходятся с карточками показателей. Библиотек для графиков не
// нужно: SVG рисует app/components/AnalyticsChart.vue.

import { DIFFICULTY_SLOPE, EFFORT_ASCENT_DIVISOR_M } from './trackDifficulty.js'
import {
  ELEVATION_NOISE_M,
  ascentOfPoints,
  descentOfPoints,
  elevationRangeOfPoints,
  haversineTerrainMeters,
  withSmoothedElevation
} from './trackTerrain.js'

// Сколько точек рисуем на графиках: больше на экране не различить
export const MAX_ANALYTICS_POINTS = 400
// Сколько столбцов по километрам рисуем: дальше километры объединяются в группы
export const MAX_KM_BINS = 48

// Границы корзин уклона для гистограммы: спуск и подъём по ступеням сложности.
// min входит, max не входит; у крайних корзин граница — бесконечность
const SLOPE_HISTOGRAM_BINS = [
  { key: 'down-steep', label: 'спуск круче 30 %', tone: 'down-steep', min: -Infinity, max: -30 },
  { key: 'down', label: 'спуск 20–30 %', tone: 'down', min: -30, max: -20 },
  { key: 'down-mild', label: 'спуск 10–20 %', tone: 'down-mild', min: -20, max: -10 },
  { key: 'down-gentle', label: 'спуск до 10 %', tone: 'down-gentle', min: -10, max: 0 },
  { key: 'up-gentle', label: 'подъём до 10 %', tone: 'up-gentle', min: 0, max: 10 },
  { key: 'up', label: 'подъём 10–20 %', tone: 'up', min: 10, max: 20 },
  { key: 'up-steep', label: 'подъём 20–35 %', tone: 'up-steep', min: 20, max: 35 },
  {
    key: 'up-very-steep',
    label: 'подъём круче 35 %',
    tone: 'up-very-steep',
    min: 35,
    max: Infinity
  }
]

function roundTo(value, digits = 1) {
  const number = Number(value)
  if (!Number.isFinite(number)) return null

  const factor = 10 ** digits
  return Math.round(number * factor) / factor
}

function roundInt(value) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.round(number) : 0
}

function looksLikePoint(value) {
  if (Array.isArray(value)) return Number.isFinite(value[0]) || Number.isFinite(value[1])
  return Boolean(value && typeof value === 'object' && ('lat' in value || 'lon' in value))
}

// Число из значения точки: null и пустая строка — это пропуск, а не ноль
function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null

  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

// Точка из [lon, lat, ele] или { lat, lon, ele }: координаты обязательны,
// высота может отсутствовать
function normalizePoint(value) {
  if (Array.isArray(value)) {
    const lon = finiteNumber(value[0])
    const lat = finiteNumber(value[1])
    if (lat === null || lon === null) return null

    return { lat, lon, ele: finiteNumber(value[2]) }
  }

  if (!value || typeof value !== 'object') return null

  const lat = finiteNumber(value.lat)
  const lon = finiteNumber(value.lon)
  if (lat === null || lon === null) return null

  return { lat, lon, ele: finiteNumber(value.ele) }
}

function normalizeSegments(segments) {
  const input = Array.isArray(segments) ? segments : []
  if (!input.length) return []

  const rawSegments = input.every(looksLikePoint) ? [input] : input

  return rawSegments
    .map((segment) => (Array.isArray(segment) ? segment : []).map(normalizePoint).filter(Boolean))
    .filter((segment) => segment.length > 1)
}

// Есть ли в треке высота: как в серверной оценке сложности, трек без единой
// ненулевой высоты считаем треком без рельефа
function rawElevationStats(segments) {
  let count = 0
  let nonZero = 0

  for (const segment of segments) {
    for (const point of segment) {
      if (!Number.isFinite(point.ele)) continue

      count += 1
      if (point.ele !== 0) nonZero += 1
    }
  }

  return { count, nonZero }
}

// Равномерная выборка по дистанции: на графике точки должны стоять через равные
// расстояния, а не через равные индексы (треки пишут точки и по метру, и по 100 м)
export function sampleByDistance(series, maxPoints = MAX_ANALYTICS_POINTS) {
  if (!Array.isArray(series) || series.length <= maxPoints) return series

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

// Сегмент с высотой после отбрасывания выбросов и сглаживания, плюс расстояние
// от начала сегмента до каждой точки
function prepareSegment(points) {
  const prepared = withSmoothedElevation(points)
  const localDistM = new Array(prepared.length).fill(0)

  for (let i = 1; i < prepared.length; i++) {
    localDistM[i] = localDistM[i - 1] + haversineTerrainMeters(prepared[i - 1], prepared[i])
  }

  return { prepared, localDistM, lengthM: localDistM[prepared.length - 1] ?? 0 }
}

// Уклоны на скользящем окне — та же формула и пороги, что в серверной оценке
// сложности. Заодно копим шаги для гистограммы долей уклонов
function collectSlopes(info, offsetM) {
  const { prepared, localDistM } = info
  const samples = []

  for (let i = 0; i < prepared.length; i++) {
    if (Number.isFinite(prepared[i].smoothEle)) {
      samples.push({ index: i, distM: localDistM[i], ele: prepared[i].smoothEle })
    }
  }

  const stats = {
    evaluatedM: 0,
    weightedSlope: 0,
    maxSlopePct: 0,
    steep20M: 0,
    steep35M: 0,
    steepDescentM: 0,
    steps: []
  }

  const { windowM, minWindowM, steepPct, verySteepPct, steepDescentPct } = DIFFICULTY_SLOPE
  let windowStart = 0

  for (let i = 1; i < samples.length; i++) {
    const end = samples[i]
    const stepM = end.distM - samples[i - 1].distM
    if (!(stepM > 0)) continue

    while (windowStart + 1 < i && end.distM - samples[windowStart + 1].distM >= windowM) {
      windowStart += 1
    }

    const windowMeters = end.distM - samples[windowStart].distM
    if (!(windowMeters >= minWindowM)) continue

    const slopePct = ((end.ele - samples[windowStart].ele) / windowMeters) * 100
    const absSlope = Math.abs(slopePct)

    stats.evaluatedM += stepM
    stats.weightedSlope += absSlope * stepM
    if (absSlope > stats.maxSlopePct) stats.maxSlopePct = absSlope
    if (absSlope > steepPct) stats.steep20M += stepM
    if (absSlope > verySteepPct) stats.steep35M += stepM
    if (slopePct < -steepDescentPct) stats.steepDescentM += stepM

    const distanceM = offsetM + end.distM
    stats.steps.push({ distanceM, stepM, slopePct })
  }

  return stats
}

// Приращения набора и сброса по тем же «ступенькам» с гистерезисом, что в
// ascentOfPoints/descentOfPoints: нужны, чтобы разложить набор по километрам,
// не меняя итоговых чисел
function elevationSteps(info, offsetM) {
  const { prepared, localDistM } = info
  const steps = []
  let reference = null

  for (let i = 0; i < prepared.length; i++) {
    const ele = prepared[i].smoothEle
    if (!Number.isFinite(ele)) continue

    if (reference === null) {
      reference = ele
      continue
    }

    const diff = ele - reference

    if (diff >= ELEVATION_NOISE_M) {
      steps.push({ distanceM: offsetM + localDistM[i], upM: diff, downM: 0 })
      reference = ele
    } else if (diff <= -ELEVATION_NOISE_M) {
      steps.push({ distanceM: offsetM + localDistM[i], upM: 0, downM: -diff })
      reference = ele
    }
  }

  return steps
}

// Высота полосы для «высотных поясов»: на маленьком перепаде шаг мелкий,
// на большом — крупный, чтобы полос оставалось немного. Тот же шаг берёт
// сравнение треков (shared/utils/trackCompare.js), чтобы пояс на обоих треках
// был одной высоты
export function altitudeBandStepM(rangeM) {
  if (rangeM <= 100) return 20
  if (rangeM <= 300) return 50
  if (rangeM <= 800) return 100
  if (rangeM <= 2000) return 200
  return 500
}

// Сколько километров пути пришлось на каждый высотный пояс. Пояса идут сверху
// вниз, как на профиле высоты; шаг подбирается по перепаду трека
function buildAltitudeBands(infos, totalM, minEle, maxEle) {
  if (!(totalM > 0) || minEle === null || maxEle === null) {
    return { stepM: 0, minM: null, maxM: null, bands: [] }
  }

  const rangeM = maxEle - minEle

  // Плоский трек: одна полоса с фактической высотой
  if (!(rangeM > 0.5)) {
    const label = `≈ ${roundInt(minEle)} м`

    return {
      stepM: 0,
      minM: roundTo(minEle),
      maxM: roundTo(maxEle),
      bands: [
        {
          key: 'flat',
          label,
          lowM: roundInt(minEle),
          highM: roundInt(maxEle),
          distanceKm: roundTo(totalM / 1000, 2) ?? 0,
          sharePct: 100,
          isPeak: true
        }
      ]
    }
  }

  const stepM = altitudeBandStepM(rangeM)
  const startM = Math.floor(minEle / stepM) * stepM
  const bandCount = Math.floor((maxEle - startM) / stepM) + 1
  const buckets = new Array(bandCount).fill(0)

  for (const info of infos) {
    const { prepared, localDistM } = info

    for (let i = 1; i < prepared.length; i++) {
      const ele = prepared[i].smoothEle
      if (!Number.isFinite(ele)) continue

      const index = Math.min(bandCount - 1, Math.max(0, Math.floor((ele - startM) / stepM)))
      buckets[index] += localDistM[i] - localDistM[i - 1]
    }
  }

  const maxDistanceM = Math.max(0, ...buckets)
  const bands = []

  for (let index = bandCount - 1; index >= 0; index--) {
    const distanceM = buckets[index]
    if (!(distanceM > 0)) continue

    const lowM = startM + index * stepM
    const highM = lowM + stepM

    bands.push({
      key: `${lowM}-${highM}`,
      label: `${lowM}–${highM} м`,
      lowM,
      highM,
      distanceKm: roundTo(distanceM / 1000, 2) ?? 0,
      sharePct: roundTo((distanceM / totalM) * 100) ?? 0,
      isPeak: distanceM === maxDistanceM
    })
  }

  return { stepM, minM: roundTo(minEle), maxM: roundTo(maxEle), bands }
}

function emptyAnalytics(reason) {
  return {
    available: false,
    reason,
    totalKm: 0,
    points: [],
    stats: null,
    charts: null
  }
}

// Аналитика целиком: итоговые числа как в серверной оценке сложности и четыре
// набора данных для графиков. Высота нужна хотя бы у одной точки — иначе
// строить рельеф и уклоны не из чего
export function buildAnalytics(segments, options = {}) {
  const { maxKmBins = MAX_KM_BINS } = options

  const normalized = normalizeSegments(segments)
  if (!normalized.length) return emptyAnalytics('no_points')

  const elevation = rawElevationStats(normalized)
  if (!elevation.count || !elevation.nonZero) return emptyAnalytics('no_elevation')

  let offsetM = 0
  let ascentM = 0
  let descentM = 0
  let minElevationM = null
  let maxElevationM = null
  const preparedSegments = []
  const points = []
  const distanceSteps = []
  const slopeStats = {
    evaluatedM: 0,
    weightedSlope: 0,
    maxSlopePct: 0,
    steep20M: 0,
    steep35M: 0,
    steepDescentM: 0,
    steps: []
  }

  for (const segment of normalized) {
    const info = prepareSegment(segment)
    const { prepared, localDistM } = info

    ascentM += ascentOfPoints(prepared)
    descentM += descentOfPoints(prepared)

    const range = elevationRangeOfPoints(prepared)
    if (range.min !== null && (minElevationM === null || range.min < minElevationM)) {
      minElevationM = range.min
    }
    if (range.max !== null && (maxElevationM === null || range.max > maxElevationM)) {
      maxElevationM = range.max
    }

    for (let i = 0; i < prepared.length; i++) {
      const point = prepared[i]
      const distanceM = offsetM + localDistM[i]

      points.push({
        distanceM,
        distanceKm: distanceM / 1000,
        lat: point.lat,
        lon: point.lon,
        smoothEle: point.smoothEle
      })

      if (i > 0) {
        distanceSteps.push({
          distanceM: offsetM + (localDistM[i - 1] + localDistM[i]) / 2,
          stepM: localDistM[i] - localDistM[i - 1]
        })
      }
    }

    const slopes = collectSlopes(info, offsetM)
    slopeStats.evaluatedM += slopes.evaluatedM
    slopeStats.weightedSlope += slopes.weightedSlope
    slopeStats.maxSlopePct = Math.max(slopeStats.maxSlopePct, slopes.maxSlopePct)
    slopeStats.steep20M += slopes.steep20M
    slopeStats.steep35M += slopes.steep35M
    slopeStats.steepDescentM += slopes.steepDescentM
    slopeStats.steps.push(...slopes.steps)

    preparedSegments.push({ info, offsetM, steps: elevationSteps(info, offsetM) })
    offsetM += info.lengthM
  }

  const totalM = offsetM
  const totalKm = totalM / 1000
  const ascentWhole = Math.round(ascentM)
  const descentWhole = Math.round(descentM)
  const evaluatedM = slopeStats.evaluatedM

  const stats = {
    distanceKm: roundTo(totalKm, 2),
    ascentM: ascentWhole,
    descentM: descentWhole,
    maxElevationM: maxElevationM === null ? null : roundTo(maxElevationM),
    minElevationM: minElevationM === null ? null : roundTo(minElevationM),
    elevationRangeM:
      maxElevationM !== null && minElevationM !== null
        ? roundTo(Math.max(0, maxElevationM - minElevationM))
        : null,
    avgSlopePct: evaluatedM > 0 ? roundTo(slopeStats.weightedSlope / evaluatedM) ?? 0 : 0,
    maxSlopePct: roundTo(slopeStats.maxSlopePct) ?? 0,
    steepSharePct: evaluatedM > 0 ? roundTo((slopeStats.steep20M / evaluatedM) * 100) ?? 0 : 0,
    steepShare35Pct: evaluatedM > 0 ? roundTo((slopeStats.steep35M / evaluatedM) * 100) ?? 0 : 0,
    steepDescentSharePct:
      evaluatedM > 0 ? roundTo((slopeStats.steepDescentM / evaluatedM) * 100) ?? 0 : 0,
    effortKm: roundTo(totalKm + ascentWhole / EFFORT_ASCENT_DIVISOR_M) ?? 0,
    evaluatedKm: roundTo(evaluatedM / 1000) ?? 0
  }

  // Корзины по километрам: на длинных треках километры объединяются в группы,
  // чтобы столбцов оставалось не больше MAX_KM_BINS. Длину округляем до сотых,
  // иначе трек ровно 12 км из-за погрешности гаверсинусов получает пустой
  // тринадцатый столбец
  const kmCount = Math.max(1, Math.ceil((roundTo(totalKm, 2) ?? totalKm) - 1e-9))
  const binSizeKm = Math.max(1, Math.ceil(kmCount / Math.max(1, maxKmBins)))
  const binCount = Math.max(1, Math.ceil(kmCount / binSizeKm))
  const bins = Array.from({ length: binCount }, (_, index) => {
    const startKm = index * binSizeKm
    const endKm = Math.min(kmCount, startKm + binSizeKm)

    return {
      key: String(index),
      index,
      startKm,
      endKm,
      label: binSizeKm === 1 ? String(startKm) : `${startKm}–${endKm}`,
      rangeLabel: binSizeKm === 1 ? `${startKm} км` : `${startKm}–${endKm} км`,
      lengthM: 0,
      upM: 0,
      downM: 0
    }
  })
  const binAt = (distanceM) =>
    Math.min(binCount - 1, Math.max(0, Math.floor(Math.max(0, distanceM) / 1000 / binSizeKm)))

  for (const step of distanceSteps) {
    bins[binAt(step.distanceM)].lengthM += step.stepM
  }

  for (const entry of preparedSegments) {
    for (const step of entry.steps) {
      const bin = bins[binAt(step.distanceM)]
      bin.upM += step.upM
      bin.downM += step.downM
    }
  }

  const climbBins = bins.map((bin) => ({
    key: bin.key,
    index: bin.index,
    label: bin.label,
    rangeLabel: bin.rangeLabel,
    startKm: bin.startKm,
    endKm: bin.endKm,
    ascentM: roundTo(bin.upM) ?? 0,
    descentM: roundTo(bin.downM) ?? 0
  }))
  const maxAscentM = Math.max(0, ...climbBins.map((bin) => bin.ascentM))
  const maxDescentM = Math.max(0, ...climbBins.map((bin) => bin.descentM))

  const effortBins = bins.map((bin) => ({
    key: bin.key,
    index: bin.index,
    label: bin.label,
    rangeLabel: bin.rangeLabel,
    startKm: bin.startKm,
    endKm: bin.endKm,
    effortKm: roundTo(bin.lengthM / 1000 + bin.upM / EFFORT_ASCENT_DIVISOR_M) ?? 0
  }))
  const effortTotalM = totalKm + ascentM / EFFORT_ASCENT_DIVISOR_M
  const effortMeanKm = binCount > 0 ? roundTo(effortTotalM / binCount) ?? 0 : 0

  const histogramBins = SLOPE_HISTOGRAM_BINS.map((bin) => {
    let meters = 0

    for (const step of slopeStats.steps) {
      if (step.slopePct >= bin.min && step.slopePct < bin.max) meters += step.stepM
    }

    return {
      key: bin.key,
      label: bin.label,
      tone: bin.tone,
      sharePct: evaluatedM > 0 ? roundTo((meters / evaluatedM) * 100) ?? 0 : 0
    }
  })

  return {
    available: true,
    reason: 'ok',
    totalKm,
    points,
    stats,
    charts: {
      slopeHistogram: {
        bins: histogramBins,
        evaluatedKm: stats.evaluatedKm
      },
      climbByKm: { bins: climbBins, maxAscentM, maxDescentM, binSizeKm },
      effortByKm: {
        bins: effortBins,
        mean: effortMeanKm,
        totalEffortKm: stats.effortKm,
        binSizeKm
      },
      altitudeBands: buildAltitudeBands(
        preparedSegments.map((entry) => entry.info),
        totalM,
        minElevationM,
        maxElevationM
      )
    }
  }
}

// Ближайшая к дистанции точка трека: по ней график показывает место на карте.
// Точки идут в порядке расстояния — обычный двоичный поиск
export function pointAtDistanceKm(points, distanceKm) {
  const list = Array.isArray(points) ? points : []
  if (!list.length) return null

  const target = Number(distanceKm)
  if (!Number.isFinite(target)) return null

  let low = 0
  let high = list.length - 1

  while (low < high) {
    const mid = (low + high) >> 1
    if (list[mid].distanceKm < target) low = mid + 1
    else high = mid
  }

  const right = list[low]
  const left = list[low - 1]

  return left && Math.abs(left.distanceKm - target) <= Math.abs(right.distanceKm - target)
    ? left
    : right
}

// Расхождение набора высоты с числом из карточки трека: графики строятся по
// точкам, прореженным для карты, поэтому небольшое отличие — норма, а вот
// заметное стоит пояснить подписью под графиками
export function analyticsAscentMismatch(stats, track) {
  const server = Number(track?.ascentM)
  const computed = Number(stats?.ascentM)
  if (!Number.isFinite(server) || server <= 0 || !Number.isFinite(computed)) return false

  return Math.abs(computed - server) > Math.max(20, server * 0.03)
}
