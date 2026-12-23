// Сравнение двух треков: разницы метрик, общие шкалы распределений и разбор
// ссылки на трек. Чистые функции без DOM и без базы — годятся для SSR,
// клиентских графиков и обычных Node-тестов.

// Относительные пути: модуль импортируют и Node-тесты, где алиас #shared
// из Nuxt не разрешается
import { DIFFICULTY_SLOPE } from './trackDifficulty.js'
import { altitudeBandStepM } from './trackAnalytics.js'

// Корзины скорости движения: шаг 0,5 км/ч, последняя — «≥ 5 км/ч». Те же
// корзины использует серверный расчёт километров (server/utils/trackPace.js),
// поэтому доли в колонках A и B всегда попадают в одинаковые строки
export const SPEED_BIN_KMH = 0.5
export const SPEED_LAST_BIN_KMH = 5

function finite(value) {
  if (value === null || value === undefined || value === '') return null

  const number = Number(value)

  return Number.isFinite(number) ? number : null
}

function roundTo(value, digits = 1) {
  const number = Number(value)
  if (!Number.isFinite(number)) return null

  const factor = 10 ** digits

  return Math.round(number * factor) / factor
}

function formatSpeedValue(value) {
  return String(roundTo(value, 1)).replace('.', ',')
}

function speedBinLabel(minKmh, maxKmh) {
  return maxKmh === null
    ? `≥ ${formatSpeedValue(minKmh)} км/ч`
    : `${formatSpeedValue(minKmh)}–${formatSpeedValue(maxKmh)} км/ч`
}

function buildSpeedBins() {
  const bins = []

  for (let value = SPEED_BIN_KMH; value < SPEED_LAST_BIN_KMH - 1e-9; value += SPEED_BIN_KMH) {
    const minKmh = roundTo(value)
    const maxKmh = roundTo(value + SPEED_BIN_KMH)

    bins.push({
      key: `${minKmh}-${maxKmh}`,
      label: speedBinLabel(minKmh, maxKmh),
      minKmh,
      maxKmh
    })
  }

  const lastMin = roundTo(SPEED_LAST_BIN_KMH)
  bins.push({
    key: `ge-${lastMin}`,
    label: speedBinLabel(lastMin, null),
    minKmh: lastMin,
    maxKmh: null
  })

  return bins
}

export const SPEED_BINS = buildSpeedBins()

// Ключ корзины для скорости, км/ч: границы те же, что у SPEED_BINS
export function speedBinKey(speedKmh) {
  const speed = finite(speedKmh)
  if (speed === null) return null

  const index = Math.min(
    SPEED_BINS.length - 1,
    Math.max(0, Math.floor((speed - SPEED_BIN_KMH) / SPEED_BIN_KMH))
  )

  return SPEED_BINS[index].key
}

// Разница A − B и относительная разница в процентах от B. Если хотя бы одного
// значения нет — и разницы нет: нулём отсутствующее число не подменяем
export function compareDelta(a, b) {
  const left = finite(a)
  const right = finite(b)
  if (left === null || right === null) return { diff: null, pct: null }

  const diff = roundTo(left - right, 2)
  const pct = right !== 0 ? roundTo((diff / Math.abs(right)) * 100) : null

  return { diff, pct }
}

// Строки сводки: что сравниваем и какая сторона «лучше», если направление
// улучшения очевидно (время — меньше, скорость — больше). Длина, набор и
// сложность нейтральны: их «лучше» зависит от задачи похода
const SUMMARY_METRICS = [
  { key: 'distanceKm', label: 'Длина', unit: 'km', prefer: null },
  { key: 'ascentM', label: 'Набор высоты', unit: 'm', prefer: null },
  { key: 'descentM', label: 'Сброс высоты', unit: 'm', prefer: null },
  { key: 'movingTimeMin', label: 'Время в движении', unit: 'min', prefer: 'lower' },
  { key: 'avgSpeedKmh', label: 'Средняя скорость', unit: 'kmh', prefer: 'higher' },
  { key: 'maxElevationM', label: 'Макс. высота', unit: 'm', prefer: null },
  { key: 'minElevationM', label: 'Мин. высота', unit: 'm', prefer: null },
  { key: 'elevationRangeM', label: 'Перепад высот', unit: 'm', prefer: null },
  { key: 'maxSlopePct', label: 'Макс. уклон', unit: 'pct', prefer: null },
  {
    key: 'steepSharePct',
    label: `Круче ${DIFFICULTY_SLOPE.steepPct} %`,
    unit: 'pct',
    prefer: 'lower'
  },
  { key: 'effortKm', label: 'Км-усилия', unit: 'km', prefer: null },
  { key: 'difficultyScore', label: 'Сложность', unit: 'score', prefer: null },
  { key: 'kcal', label: 'Калории', unit: 'kcal', prefer: null }
]

// Средняя скорость — не поле трека, а итог pace-расчёта сервера: остальные
// числа берём из метаданных трека
function summaryValue(track, pace, key) {
  if (key === 'avgSpeedKmh') return finite(pace?.avgSpeedKmh)

  return finite(track?.[key])
}

export function buildSummaryRows(trackA, trackB, paceA = null, paceB = null) {
  const rows = []

  for (const metric of SUMMARY_METRICS) {
    const valueA = summaryValue(trackA, paceA, metric.key)
    const valueB = summaryValue(trackB, paceB, metric.key)
    if (valueA === null && valueB === null) continue

    const { diff, pct } = compareDelta(valueA, valueB)
    let winner = null

    if (diff !== null && diff !== 0 && metric.prefer) {
      const aBetter = metric.prefer === 'lower' ? valueA < valueB : valueA > valueB
      winner = aBetter ? 'a' : 'b'
    }

    rows.push({
      key: metric.key,
      label: metric.label,
      unit: metric.unit,
      prefer: metric.prefer,
      valueA,
      valueB,
      diff,
      pct,
      winner
    })
  }

  return rows
}

function shareOfBins(bins, key) {
  const list = Array.isArray(bins) ? bins : []
  const found = list.find((bin) => bin?.key === key)

  return finite(found?.sharePct)
}

// Скорости: строки — общие корзины SPEED_BINS, доли — из pace каждого трека.
// У трека без отметок времени доля null: в колонке будет прочерк, а не ноль
export function compareSpeedBins(paceA, paceB) {
  const availableA = paceA?.available === true
  const availableB = paceB?.available === true

  const bins = SPEED_BINS.map((bin) => ({
    key: bin.key,
    label: bin.label,
    shareA: availableA ? shareOfBins(paceA?.speedBins?.bins, bin.key) : null,
    shareB: availableB ? shareOfBins(paceB?.speedBins?.bins, bin.key) : null
  }))

  return { available: availableA || availableB, availableA, availableB, bins }
}

function slopeBinsOf(analytics) {
  const bins = analytics?.charts?.slopeHistogram?.bins

  return Array.isArray(bins) ? bins : []
}

// Доли уклонов: корзины фиксированные (SLOPE_HISTOGRAM_BINS в trackAnalytics),
// поэтому строки выравниваются по ключу
export function compareSlopeBins(analyticsA, analyticsB) {
  const listA = slopeBinsOf(analyticsA)
  const listB = slopeBinsOf(analyticsB)
  const template = listA.length ? listA : listB

  const bins = template.map((bin) => ({
    key: bin.key,
    label: bin.label,
    tone: bin.tone ?? null,
    shareA: listA.length ? shareOfBins(listA, bin.key) : null,
    shareB: listB.length ? shareOfBins(listB, bin.key) : null
  }))

  return {
    available: bins.length > 0,
    availableA: listA.length > 0,
    availableB: listB.length > 0,
    bins
  }
}


function usablePoints(points) {
  const list = Array.isArray(points) ? points : []

  return list
    .filter((point) => Number.isFinite(point?.distanceM) && Number.isFinite(point?.smoothEle))
    .map((point) => ({ distanceM: point.distanceM, elevationM: point.smoothEle }))
}

function elevationBuckets(points, startM, stepM, bandCount) {
  const buckets = new Array(bandCount).fill(0)
  let totalM = 0

  for (let i = 1; i < points.length; i++) {
    const stepMeters = points[i].distanceM - points[i - 1].distanceM
    if (!(stepMeters > 0)) continue

    const index = Math.min(
      bandCount - 1,
      Math.max(0, Math.floor((points[i].elevationM - startM) / stepM))
    )

    buckets[index] += stepMeters
    totalM += stepMeters
  }

  return { buckets, totalM }
}

function shareOfTotal(meters, totalM) {
  if (!(totalM > 0)) return null

  return roundTo((meters / totalM) * 100) ?? 0
}

// Высотные пояса на общей шкале: шаг ступени один на оба трека (по общему
// перепаду), поэтому строки сравниваются напрямую — в отличие от блоков
// «Высотные пояса» на страницах самих треков
export function compareElevationBands(pointsA, pointsB) {
  const listA = usablePoints(pointsA)
  const listB = usablePoints(pointsB)
  const availableA = listA.length > 1
  const availableB = listB.length > 1

  if (!availableA && !availableB) {
    return { available: false, availableA, availableB, stepM: 0, bins: [] }
  }

  const elevations = [...listA, ...listB].map((point) => point.elevationM)
  const minEle = Math.min(...elevations)
  const maxEle = Math.max(...elevations)
  const rangeM = maxEle - minEle

  // Плоский случай: одна строка с фактической высотой
  if (!(rangeM > 0.5)) {
    const lowM = Math.round(minEle)

    return {
      available: true,
      availableA,
      availableB,
      stepM: 0,
      bins: [
        {
          key: 'flat',
          label: `≈ ${lowM} м`,
          lowM,
          highM: Math.round(maxEle),
          shareA: availableA ? 100 : null,
          shareB: availableB ? 100 : null
        }
      ]
    }
  }

  const stepM = altitudeBandStepM(rangeM)
  const startM = Math.floor(minEle / stepM) * stepM
  const bandCount = Math.floor((maxEle - startM) / stepM) + 1
  const dataA = elevationBuckets(listA, startM, stepM, bandCount)
  const dataB = elevationBuckets(listB, startM, stepM, bandCount)
  const bins = []

  // Пояса идут сверху вниз, как на профиле высоты
  for (let index = bandCount - 1; index >= 0; index--) {
    const metersA = dataA.buckets[index]
    const metersB = dataB.buckets[index]
    if (!(metersA > 0) && !(metersB > 0)) continue

    const lowM = startM + index * stepM
    const highM = lowM + stepM

    bins.push({
      key: `${lowM}-${highM}`,
      label: `${lowM}–${highM} м`,
      lowM,
      highM,
      shareA: dataA.totalM > 0 ? shareOfTotal(metersA, dataA.totalM) : null,
      shareB: dataB.totalM > 0 ? shareOfTotal(metersB, dataB.totalM) : null
    })
  }

  return { available: true, availableA, availableB, stepM, bins }
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

// Ссылка на трек или slug из поля ввода: принимаем полный URL страницы трека,
// /track/<slug>, /compare?a=..&b=.. и просто slug или uuid
export function trackRefFromInput(value) {
  let text = String(value ?? '').trim()
  if (!text) return ''

  if (/^https?:\/\//i.test(text) || text.startsWith('/')) {
    const trackMatch = /\/track\/([^/?#]+)/i.exec(text)
    if (trackMatch) return safeDecode(trackMatch[1])

    const compareMatch = /[?&](?:a|b)=([^&#]+)/i.exec(text)
    if (compareMatch) return safeDecode(compareMatch[1])
  }

  text = text.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '')

  return safeDecode(text)
}

// Адрес страницы сравнения: пустые значения в query не попадают
export function buildComparePath(a, b) {
  const params = new URLSearchParams()
  if (a) params.set('a', String(a))
  if (b) params.set('b', String(b))

  const query = params.toString()

  return query ? `/compare?${query}` : '/compare'
}

