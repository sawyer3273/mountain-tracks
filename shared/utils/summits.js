// Вершины и перевалы на треке: чистый расчёт по профилю высоты, без базы и сети.
// Работает по той же сглаженной серии, что и график профиля
// (shared/utils/elevationSeries.js), поэтому метки на графике не расходятся с линией.
// Названия из OpenStreetMap подставляет сервер (server/utils/summitOsm.js), здесь
// только запасные имена «Вершина 2 143 м» и «Перевал 1 920 м».
// Готовый код — server/utils/trackSummits.js (таблица track_summits).

import { buildProfileSeries } from './elevationSeries.js'

// Подъём и спуск меньше этого значения — шум высотомера, а не гора или перевал
export const SUMMIT_NOISE_M = 3
// Чистый подъём от седла до вершины: 100 м отделяет настоящую вершину от бугра
export const SUMMIT_PROMINENCE_M = 100
// Перевал — впадина с подъёмом не меньше 40 м к обеим соседним вершинам
export const SUMMIT_PASS_RISE_M = 40
// Совсем рядом стоящие кандидаты — одна гора: склеиваем в пределах 400 м
export const SUMMIT_MERGE_DISTANCE_M = 400
// Сколько вершин максимум оставляем на трек: защита от шумного GPX
export const SUMMIT_MAX_COUNT = 20
// Длина названия вершины или перевала — как у названия трека, только короче
export const SUMMIT_NAME_MAX_LENGTH = 80

export const SUMMIT_KINDS = ['peak', 'pass']

const GROUP_RE = /\B(?=(\d{3})+(?!\d))/g

// Запасное имя: «Вершина 2 143 м» или «Перевал 1 920 м». Пробел между разрядами —
// обычный, как в остальных подписях страницы
export function fallbackSummitName(kind, elevationM) {
  const label = kind === 'pass' ? 'Перевал' : 'Вершина'
  // null нельзя приводить к числу: Number(null) === 0 дал бы «Вершина 0 м»
  if (elevationM === null || elevationM === undefined) return label

  const rounded = Math.round(Number(elevationM))
  if (!Number.isFinite(rounded)) return label

  return `${label} ${String(rounded).replace(GROUP_RE, ' ')} м`
}

// Границы сегмента вокруг точки: через разрыв сегментов трек не идёт, поэтому
// и подъём, и проминенс считаются только внутри своего сегмента
function segmentBoundsOf(series, index) {
  const segmentIndex = series[index].segmentIndex
  let from = index
  let to = index

  while (from > 0 && series[from - 1].segmentIndex === segmentIndex) from -= 1
  while (to < series.length - 1 && series[to + 1].segmentIndex === segmentIndex) to += 1

  return { from, to }
}

// Поворотные точки профиля с запасом по шуму: вершина — локальный максимум, от
// которого трек ушёл вниз больше чем на шум, впадина — наоборот. Возвращаем индексы
// в общей серии, поэтому точки не теряются даже при сглаживании
function segmentTurningPoints(series, from, to, noiseM) {
  const turns = []
  if (to - from < 2) return turns

  let pivot = from
  let direction = 0

  for (let i = from + 1; i <= to; i++) {
    const diff = series[i].elevationM - series[pivot].elevationM

    if (direction === 0) {
      if (diff >= noiseM) {
        direction = 1
        pivot = i
      } else if (diff <= -noiseM) {
        // Трек начинается спуском: старт — граничная вершина
        direction = -1
        turns.push({ index: from, kind: 'peak' })
        pivot = i
      }
    } else if (direction === 1) {
      if (diff > 0) {
        pivot = i
      } else if (diff <= -noiseM) {
        turns.push({ index: pivot, kind: 'peak' })
        direction = -1
        pivot = i
      }
    } else if (diff < 0) {
      pivot = i
    } else if (diff >= noiseM) {
      turns.push({ index: pivot, kind: 'valley' })
      direction = 1
      pivot = i
    }
  }

  // Трек закончился на подъёме: конец тоже вершина
  if (direction === 1) turns.push({ index: pivot, kind: 'peak' })

  return turns
}

function turningPoints(series, noiseM) {
  const turns = []
  let start = 0

  while (start < series.length) {
    const end = segmentBoundsOf(series, start).to

    for (const turn of segmentTurningPoints(series, start, end, noiseM)) turns.push(turn)

    start = end + 1
  }

  return turns
}

// Минимум на одной стороне вершины до первой точки выше неё: это и есть седло
// (key col) с этой стороны. Если выше не встретилось — берём самый низ стороны
function sideMinimum(series, index, step, bound, peakEle) {
  let min = peakEle

  for (let i = index + step; step < 0 ? i >= bound : i <= bound; i += step) {
    const ele = series[i].elevationM

    if (ele > peakEle) return min
    if (ele < min) min = ele
  }

  return min
}

// Проминенс: на сколько вершина выше более высокой из двух седел. Верхняя из двух
// седловин — та, до которой подъём к более высокой горе короче
function prominenceOf(series, index) {
  const point = series[index]
  const { from, to } = segmentBoundsOf(series, index)
  const leftMin = sideMinimum(series, index, -1, from, point.elevationM)
  const rightMin = sideMinimum(series, index, 1, to, point.elevationM)

  return Math.max(0, point.elevationM - Math.max(leftMin, rightMin))
}

function makeItem(kind, point, prominenceM, distanceM) {
  const elevationM = Math.round(point.elevationM)

  return {
    kind,
    name: fallbackSummitName(kind, elevationM),
    nameSource: 'auto',
    elevationM,
    prominenceM: Math.max(0, Math.round(prominenceM)),
    distanceM: Math.max(0, Math.round(distanceM)),
    lat: point.lat,
    lon: point.lon
  }
}

// Склеиваем соседние кандидаты ближе 400 м: из двух бугров одной горы остаётся
// более значимый
function mergeClosePeaks(peaks, mergeDistanceM) {
  const merged = []

  for (const peak of peaks) {
    const last = merged[merged.length - 1]
    const close =
      last &&
      peak.segmentIndex === last.segmentIndex &&
      Math.abs(peak.distanceM - last.distanceM) < mergeDistanceM

    if (!close) {
      merged.push(peak)
    } else if (peak.prominenceM > last.prominenceM) {
      merged[merged.length - 1] = peak
    }
  }

  return merged
}

// Вершины и перевалы по сегментам трека [[lon, lat, ele], ...] (как их отдаёт
// parseGpxPoints). available: false — высоты нет у большинства точек, искать нечего.
// items отсортированы по расстоянию от старта, у каждого — запасное имя
export function detectSummits(segments, options = {}) {
  const {
    prominenceM = SUMMIT_PROMINENCE_M,
    passRiseM = SUMMIT_PASS_RISE_M,
    mergeDistanceM = SUMMIT_MERGE_DISTANCE_M,
    maxCount = SUMMIT_MAX_COUNT,
    noiseM = SUMMIT_NOISE_M
  } = options

  const empty = { available: false, items: [] }
  const { available, series } = buildProfileSeries(segments)
  if (!available) return empty

  const turns = turningPoints(series, noiseM)
  const peaks = []

  for (const turn of turns) {
    if (turn.kind !== 'peak') continue

    const point = series[turn.index]
    const prominence = prominenceOf(series, turn.index)
    if (prominence < prominenceM) continue

    peaks.push({
      ...makeItem('peak', point, prominence, point.distanceKm * 1000),
      index: turn.index,
      segmentIndex: point.segmentIndex
    })
  }

  // Сначала оставляем самые значимые вершины, потом возвращаем порядок по треку
  const kept = mergeClosePeaks(peaks, mergeDistanceM)
    .sort((a, b) => b.prominenceM - a.prominenceM)
    .slice(0, Math.max(0, maxCount))
    .sort((a, b) => a.index - b.index)

  const passes = []

  // Перевал — самая низкая точка между соседними вершинами, если от неё до обеих
  // вершин подниматься не меньше passRiseM
  for (let i = 1; i < kept.length; i++) {
    const previous = kept[i - 1]
    const next = kept[i]
    if (previous.segmentIndex !== next.segmentIndex) continue

    let lowIndex = -1

    for (let j = previous.index + 1; j < next.index; j++) {
      if (lowIndex === -1 || series[j].elevationM < series[lowIndex].elevationM) lowIndex = j
    }

    if (lowIndex === -1) continue

    const low = series[lowIndex]
    const riseLeft = previous.elevationM - low.elevationM
    const riseRight = next.elevationM - low.elevationM
    if (riseLeft < passRiseM || riseRight < passRiseM) continue

    passes.push({
      ...makeItem('pass', low, Math.min(riseLeft, riseRight), low.distanceKm * 1000),
      index: lowIndex
    })
  }

  const items = [...kept, ...passes]
    .sort((a, b) => a.index - b.index)
    .map(({ index, segmentIndex, ...item }) => item)

  return { available: true, items }
}

// Точка профиля ближе всего к расстоянию от старта: по ней сервер ставит
// добавленную вручную вершину или перевал
export function summitPointAtDistance(segments, distanceM) {
  const target = Number(distanceM)

  if (!Number.isFinite(target) || target < 0) return null

  const { available, series } = buildProfileSeries(segments)
  if (!available) return null

  const targetKm = target / 1000
  let best = series[0]

  for (const point of series) {
    if (Math.abs(point.distanceKm - targetKm) < Math.abs(best.distanceKm - targetKm)) best = point
  }

  return {
    lat: best.lat,
    lon: best.lon,
    elevationM: Math.round(best.elevationM),
    distanceM: Math.max(0, Math.round(best.distanceKm * 1000))
  }
}

