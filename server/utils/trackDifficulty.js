import {
  NAISMITH_ASCENT_M_PER_HOUR,
  NAISMITH_SPEED_KMH
} from '#shared/utils/trackCalories'
import {
  DIFFICULTY_LEVELS,
  DIFFICULTY_SLOPE,
  EFFORT_ASCENT_DIVISOR_M
} from '#shared/utils/trackDifficulty'
import { parseGpxTrack } from './gpxPoints.js'
import {
  ascentOfPoints,
  descentOfPoints,
  distanceOfPoints,
  elevationRangeOfPoints,
  haversineTerrainMeters,
  withSmoothedElevation
} from '#shared/utils/trackTerrain'

// Оценка сложности трека — ориентир по профилю, а не официальная категория.
// Формула детерминированная и pure: на вход точки (lat, lon, ele), на выход
// метрики, балл и уровень. Все коэффициенты собраны в DIFFICULTY_CONFIG —
// меняете их здесь, логику расчёта трогать не нужно. После смены коэффициентов
// или версии формулы увеличьте version и запустите npm run difficulty:backfill.

export const DIFFICULTY_CONFIG = {
  // Версия формулы пишется в tracks.difficulty_version и в отчёт бэкфилла
  version: 1,
  // Короткие треки и треки без перепада высоты не оцениваем
  minDistanceKm: 1,
  minElevationRangeM: 3,
  // Уклон считаем на окне ~100 м, а не между соседними точками: так шум GPS
  // и плотные/редкие точки не превращают ровный подъём в «стену»
  slopeWindowM: DIFFICULTY_SLOPE.windowM,
  // Слишком короткое окно (меньше 20 м) для уклона не используем
  slopeMinWindowM: DIFFICULTY_SLOPE.minWindowM,
  steepSlopePct: DIFFICULTY_SLOPE.steepPct,
  verySteepSlopePct: DIFFICULTY_SLOPE.verySteepPct,
  steepDescentPct: DIFFICULTY_SLOPE.steepDescentPct,
  // Километры-усилия по Нейсмиту: 100 м набора = 1 км горизонтали
  effortAscentDivisorM: EFFORT_ASCENT_DIVISOR_M,
  // Надбавка за долю пути с уклоном круче 20 %: 10 % крутого пути = +1 балл
  steepShareCoefficient: 10,
  // Высота выше 2500 м: за каждые 500 м добавляем 2 балла
  altitudeThresholdM: 2500,
  altitudeStepM: 500,
  altitudeBonusPerStep: 2,
  // Небольшая надбавка за спуск круче 30 % (колени и риск): 10 % пути = +0.5
  steepDescentShareCoefficient: 5,
  // Спуск в оценке времени по Нейсмиту: 1 час на 1500 м сброса
  naismithDescentMPerHour: 1500,
  // Границы уровней: до 10 — лёгкий, 10–20 — средний, 20–35 — сложный, выше 35 —
  // очень сложный. Берём из общего модуля, чтобы подписи градации в интерфейсе
  // не разошлись с классификацией
  levels: DIFFICULTY_LEVELS.map((level) => ({
    maxExclusive: level.maxScore ?? Infinity,
    level: level.key
  }))
}

export function roundDifficulty(value, digits = 1) {
  const number = Number(value)

  if (!Number.isFinite(number)) return null

  const factor = 10 ** digits

  return Math.round(number * factor) / factor
}

function emptyResult(status, config) {
  return {
    status,
    difficultyLevel: null,
    difficultyScore: null,
    distanceKm: 0,
    ascentM: 0,
    descentM: 0,
    maxElevationM: null,
    minElevationM: null,
    elevationRangeM: null,
    avgSlopePct: 0,
    maxSlopePct: 0,
    steepSharePct: 0,
    steepShare35Pct: 0,
    steepDescentSharePct: 0,
    ascentPerKm: 0,
    estimatedTimeH: 0,
    altitudeFlag: false,
    breakdown: {
      effortKm: 0,
      steepBonus: 0,
      altitudeBonus: 0,
      descentBonus: 0
    },
    difficultyVersion: config.version
  }
}

function isPointObject(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    ('lat' in value || 'lon' in value)
  )
}

// Точка в одном виде. Объект — { lat, lon, ele }, массив — [lon, lat, ele],
// как в остальном проекте (gpxPoints.js)
function normalizePoint(value) {
  if (Array.isArray(value)) {
    const lon = Number(value[0])
    const lat = Number(value[1])
    const ele = Number(value[2])

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null

    return { lat, lon, ele: Number.isFinite(ele) ? ele : null }
  }

  if (value === null || typeof value !== 'object') return null

  const lat = Number(value.lat)
  const lon = Number(value.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null

  const ele = Number(value.ele)

  return { lat, lon, ele: Number.isFinite(ele) ? ele : null }
}

// Вход — массив точек или массив сегментов (как отдаёт parseGpxTrack).
// Разрывы между сегментами не соединяем: каждый считается отдельно
function normalizeSegments(input) {
  if (!Array.isArray(input) || !input.length) return []

  let rawSegments

  if (isPointObject(input[0])) {
    rawSegments = [input]
  } else if (Array.isArray(input[0]) && (Array.isArray(input[0][0]) || isPointObject(input[0][0]))) {
    rawSegments = input
  } else {
    // Массив точек-массивов [lon, lat, ele] — один сегмент
    rawSegments = [input]
  }

  return rawSegments
    .map((segment) =>
      (Array.isArray(segment) ? segment : []).map(normalizePoint).filter(Boolean)
    )
    .filter((segment) => segment.length > 1)
}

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

// Сэмплы с высотой и накопленной дистанцией внутри сегмента
function slopeSamplesOf(prepared) {
  const samples = []
  let distM = 0

  for (let i = 0; i < prepared.length; i++) {
    if (i > 0) distM += haversineTerrainMeters(prepared[i - 1], prepared[i])

    if (Number.isFinite(prepared[i].smoothEle)) {
      samples.push({ distM, ele: prepared[i].smoothEle })
    }
  }

  return samples
}

// Уклоны на скользящем окне по расстоянию: для каждого шага берём окно до
// 100 м назад (пока путь короче — сколько есть, но не меньше 20 м). Шаг
// относится к окну целиком, поэтому доля крутых участков — это доля пути.
function slopeStatsOfSegment(prepared, config) {
  const samples = slopeSamplesOf(prepared)
  const stats = {
    evaluatedM: 0,
    weightedSlope: 0,
    maxSlopePct: 0,
    steep20M: 0,
    steep35M: 0,
    steepDescentM: 0
  }

  let windowStart = 0

  for (let i = 1; i < samples.length; i++) {
    const end = samples[i]
    const stepM = end.distM - samples[i - 1].distM
    if (!(stepM > 0)) continue

    while (
      windowStart + 1 < i &&
      end.distM - samples[windowStart + 1].distM >= config.slopeWindowM
    ) {
      windowStart += 1
    }

    const windowM = end.distM - samples[windowStart].distM
    if (!(windowM >= config.slopeMinWindowM)) continue

    const slopePct = ((end.ele - samples[windowStart].ele) / windowM) * 100
    const absSlope = Math.abs(slopePct)

    stats.evaluatedM += stepM
    stats.weightedSlope += absSlope * stepM
    if (absSlope > stats.maxSlopePct) stats.maxSlopePct = absSlope
    if (absSlope > config.steepSlopePct) stats.steep20M += stepM
    if (absSlope > config.verySteepSlopePct) stats.steep35M += stepM
    if (slopePct < -config.steepDescentPct) stats.steepDescentM += stepM
  }

  return stats
}

// Разбивка балла по слагаемым: нужна и для расчёта, и для подсказки «из чего
// сложилась оценка» без повторения коэффициентов в интерфейсе
export function explainDifficulty(
  {
    distanceKm = 0,
    ascentM = 0,
    maxElevationM = null,
    steepSharePct = 0,
    steepDescentSharePct = 0
  } = {},
  config = DIFFICULTY_CONFIG
) {
  const distance = Math.max(0, Number(distanceKm) || 0)
  const ascent = Math.max(0, Number(ascentM) || 0)
  const maxElevation = Number(maxElevationM)
  const effortKm = distance + ascent / config.effortAscentDivisorM
  const steep = Math.max(0, Number(steepSharePct) || 0)
  const steepDescent = Math.max(0, Number(steepDescentSharePct) || 0)
  const altitudeAbove =
    Number.isFinite(maxElevation) && maxElevation > config.altitudeThresholdM
      ? (maxElevation - config.altitudeThresholdM) / config.altitudeStepM
      : 0

  return {
    effortKm: roundDifficulty(effortKm),
    steepBonus: roundDifficulty((steep / 100) * config.steepShareCoefficient),
    altitudeBonus: roundDifficulty(altitudeAbove * config.altitudeBonusPerStep),
    descentBonus: roundDifficulty((steepDescent / 100) * config.steepDescentShareCoefficient),
    altitudeFlag: altitudeAbove > 0
  }
}

function levelForScore(score, config) {
  const level = config.levels.find((rule) => score < rule.maxExclusive)

  return level?.level ?? null
}

function assessPreparedSegments(preparedSegments, config, statusOverride = null) {
  if (statusOverride) return emptyResult(statusOverride, config)

  let distanceM = 0
  let ascentM = 0
  let descentM = 0
  let maxElevationM = null
  let minElevationM = null
  const totalSlope = {
    evaluatedM: 0,
    weightedSlope: 0,
    maxSlopePct: 0,
    steep20M: 0,
    steep35M: 0,
    steepDescentM: 0
  }

  for (const segment of preparedSegments) {
    distanceM += distanceOfPoints(segment)
    ascentM += ascentOfPoints(segment)
    descentM += descentOfPoints(segment)

    const range = elevationRangeOfPoints(segment)
    if (range.min !== null && (minElevationM === null || range.min < minElevationM)) {
      minElevationM = range.min
    }
    if (range.max !== null && (maxElevationM === null || range.max > maxElevationM)) {
      maxElevationM = range.max
    }

    const slopes = slopeStatsOfSegment(segment, config)
    totalSlope.evaluatedM += slopes.evaluatedM
    totalSlope.weightedSlope += slopes.weightedSlope
    totalSlope.maxSlopePct = Math.max(totalSlope.maxSlopePct, slopes.maxSlopePct)
    totalSlope.steep20M += slopes.steep20M
    totalSlope.steep35M += slopes.steep35M
    totalSlope.steepDescentM += slopes.steepDescentM
  }

  const distanceKm = roundDifficulty(distanceM / 1000, 2)
  const ascentWhole = Math.round(ascentM)
  const descentWhole = Math.round(descentM)

  if (distanceKm < config.minDistanceKm) {
    return {
      ...emptyResult('too_short', config),
      distanceKm,
      ascentM: ascentWhole,
      descentM: descentWhole,
      maxElevationM: maxElevationM === null ? null : roundDifficulty(maxElevationM),
      minElevationM: minElevationM === null ? null : roundDifficulty(minElevationM)
    }
  }

  const elevationRangeM =
    maxElevationM !== null && minElevationM !== null
      ? roundDifficulty(Math.max(0, maxElevationM - minElevationM))
      : null

  if (elevationRangeM === null || elevationRangeM < config.minElevationRangeM) {
    return {
      ...emptyResult('no_relief', config),
      distanceKm,
      ascentM: ascentWhole,
      descentM: descentWhole,
      maxElevationM: maxElevationM === null ? null : roundDifficulty(maxElevationM),
      minElevationM: minElevationM === null ? null : roundDifficulty(minElevationM),
      elevationRangeM
    }
  }


  const evaluatedM = totalSlope.evaluatedM
  const avgSlopePct =
    evaluatedM > 0 ? roundDifficulty(totalSlope.weightedSlope / evaluatedM) : 0
  const maxSlopePct = roundDifficulty(totalSlope.maxSlopePct) ?? 0
  const steepSharePct =
    evaluatedM > 0 ? roundDifficulty((totalSlope.steep20M / evaluatedM) * 100) ?? 0 : 0
  const steepShare35Pct =
    evaluatedM > 0 ? roundDifficulty((totalSlope.steep35M / evaluatedM) * 100) ?? 0 : 0
  const steepDescentSharePct =
    evaluatedM > 0 ? roundDifficulty((totalSlope.steepDescentM / evaluatedM) * 100) ?? 0 : 0

  const maxElevationRounded = roundDifficulty(maxElevationM)
  const minElevationRounded = roundDifficulty(minElevationM)
  // Нейсмит с поправкой на спуск: D / 4 км/ч + A / 600 м/ч + сброс / 1500 м/ч
  const estimatedTimeH =
    roundDifficulty(
      distanceKm / NAISMITH_SPEED_KMH +
        ascentWhole / NAISMITH_ASCENT_M_PER_HOUR +
        descentWhole / config.naismithDescentMPerHour
    ) ?? 0

  const breakdown = explainDifficulty(
    {
      distanceKm,
      ascentM: ascentWhole,
      maxElevationM: maxElevationRounded,
      steepSharePct,
      steepDescentSharePct
    },
    config
  )
  const score = roundDifficulty(
    breakdown.effortKm +
      breakdown.steepBonus +
      breakdown.altitudeBonus +
      breakdown.descentBonus
  )

  return {
    status: 'ok',
    difficultyLevel: score === null ? null : levelForScore(score, config),
    difficultyScore: score,
    distanceKm,
    ascentM: ascentWhole,
    descentM: descentWhole,
    maxElevationM: maxElevationRounded,
    minElevationM: minElevationRounded,
    elevationRangeM,
    avgSlopePct,
    maxSlopePct,
    steepSharePct,
    steepShare35Pct,
    steepDescentSharePct,
    ascentPerKm: distanceKm > 0 ? roundDifficulty(ascentWhole / distanceKm) : 0,
    estimatedTimeH,
    altitudeFlag: breakdown.altitudeFlag,
    breakdown,
    difficultyVersion: config.version
  }
}

// Чистая оценка сложности по точкам или сегментам. Не читает файлы и БД,
// поэтому один и тот же вход всегда даёт один и тот же результат
export function assessTrackDifficulty(input, config = DIFFICULTY_CONFIG) {
  const segments = normalizeSegments(input)

  if (!segments.length) return emptyResult('no_elevation', config)

  const rawStats = rawElevationStats(segments)
  // Все высоты нулевые — так выглядит GPX без нормальных данных о рельефе
  if (rawStats.count === 0 || rawStats.nonZero === 0) {
    return emptyResult('no_elevation', config)
  }

  const prepared = segments.map(withSmoothedElevation)
  const result = assessPreparedSegments(prepared, config)

  // Если после отбрасывания выбросов высот не осталось, это тоже «нет высоты»
  if (result.maxElevationM === null) {
    return emptyResult('no_elevation', config)
  }

  return result
}

const GPX_ROOT_RE = /<gpx\b([^>]*)>/i
const ELE_OPEN_RE = /<ele\b([^>]*)>/i
const UNIT_ATTR_RE = /\b(?:units?|elevationunits?|eleunits?)\s*=\s*["']([^"']+)["']/i
const FOOT_UNIT_RE = /^(?:ft|foot|feet|фут|футы|футов)$/i

// GPX 1.1 хранит высоту в метрах. Если в файле явно указаны футы (units="feet"
// на корне или unit="ft" у <ele>), переводим высоты в метры. Нестандартных
// догадок по формату файла не делаем: без явного атрибута считаем метры
export function elevationScaleOfGpx(gpx) {
  const text = typeof gpx === 'string' ? gpx : ''
  const rootAttrs = GPX_ROOT_RE.exec(text)?.[1] ?? ''
  const eleAttrs = ELE_OPEN_RE.exec(text)?.[1] ?? ''
  const unit = UNIT_ATTR_RE.exec(rootAttrs)?.[1] ?? UNIT_ATTR_RE.exec(eleAttrs)?.[1]

  return unit && FOOT_UNIT_RE.test(unit.trim()) ? 0.3048 : 1
}

// Разбор GPX и оценка сложности. Бросает ошибку только если в GPX нет точек:
// это уже не «нет высоты», а файл, который не удалось разобрать
export function assessGpxDifficulty(gpx, config = DIFFICULTY_CONFIG) {
  const segments = parseGpxTrack(gpx)

  if (!segments.length) throw new Error('В GPX нет точек трека')

  const scale = elevationScaleOfGpx(gpx)
  const input =
    scale === 1
      ? segments
      : segments.map((points) =>
          points.map((point) => ({
            ...point,
            ele: Number.isFinite(point.ele) ? point.ele * scale : null
          }))
        )

  return assessTrackDifficulty(input, config)
}

