// Точки на привалах: пока группа стоит на месте, GPS пишет десятки и сотни
// почти одинаковых точек — они раздувают GPX и тормозят карту. Из такой стоянки
// оставляем первую и последнюю точки (линия входа и выхода остаётся на месте),
// а промежуточные удаляет редактор трека.
//
// Модуль общий для клиента и сервера, как и поиск битых точек: функции чистые,
// точки — в компактном виде редактора [lon, lat, ele, time]. Точки без времени
// не трогаем: длительность стоянки по ним не определить.

// Привал по умолчанию: 5 минут и радиус 100 метров
export const DEFAULT_REST_MINUTES = 5
export const DEFAULT_REST_RADIUS_M = 100
// Границы параметров в окне очистки
export const REST_MINUTES_MIN = 1
export const REST_MINUTES_MAX = 180
export const REST_RADIUS_MIN_M = 10
export const REST_RADIUS_MAX_M = 5000

// Минимум точек в стоянке: крайние остаются, поэтому нужна хотя бы одна
// внутренняя точка, которую можно убрать
const MIN_REST_POINTS = 3

// Метры в одном градусе широты — та же локальная проекция, что и в поиске
// ближайшего места линии (app/composables/useTrackEditor.js). На расстояниях
// радиуса (сотни метров) погрешность незаметна, а считается она быстрее haversine
const METERS_PER_DEGREE = 111320

function clampNumber(value, fallback, min, max) {
  if (value === null || value === undefined || value === '') return fallback

  const number = Number(value)

  if (!Number.isFinite(number)) return fallback

  return Math.min(max, Math.max(min, number))
}

export function normalizeRestOptions(options = {}) {
  return {
    minutes: clampNumber(options.minutes, DEFAULT_REST_MINUTES, REST_MINUTES_MIN, REST_MINUTES_MAX),
    radiusM: clampNumber(options.radiusM, DEFAULT_REST_RADIUS_M, REST_RADIUS_MIN_M, REST_RADIUS_MAX_M)
  }
}

function toRestPoint(value) {
  return {
    lon: Number(value?.[0]),
    lat: Number(value?.[1]),
    time: Number.isFinite(value?.[3]) ? Number(value[3]) : null
  }
}

// Индексы точек одного сегмента (0-based), которые можно убрать как привал.
// Привал — подряд идущие точки в радиусе от его первой точки; если он длится
// не меньше порога минут и в нём есть что убирать, удаляются все точки, кроме
// первой и последней. Крайние остаются на месте, поэтому линия трека не меняет
// формы, а следующая стоянка ищется уже от последней точки привала.
export function findRestPointsInSegment(points, options = {}) {
  const list = (Array.isArray(points) ? points : []).map(toRestPoint)
  const count = list.length

  if (count < MIN_REST_POINTS) return []

  const { minutes, radiusM } = normalizeRestOptions(options)
  const minMs = minutes * 60000
  const radiusSq = radiusM * radiusM
  const removed = []
  let start = 0

  while (start <= count - MIN_REST_POINTS) {
    const anchor = list[start]

    if (anchor.time === null || !Number.isFinite(anchor.lon) || !Number.isFinite(anchor.lat)) {
      start += 1
      continue
    }

    const lonScale = METERS_PER_DEGREE * Math.cos((anchor.lat * Math.PI) / 180)
    let end = start + 1

    while (end < count) {
      const point = list[end]

      // Точка без времени обрывает стоянку: её длительность уже не посчитать
      if (point.time === null) break

      const dx = (point.lon - anchor.lon) * lonScale
      const dy = (point.lat - anchor.lat) * METERS_PER_DEGREE

      if (dx * dx + dy * dy > radiusSq) break

      end += 1
    }

    // end — первая точка вне радиуса (или без времени, или конец сегмента)
    const last = end - 1
    const span = last > start ? list[last].time - anchor.time : 0

    if (last - start + 1 >= MIN_REST_POINTS && span >= minMs) {
      for (let index = start + 1; index < last; index += 1) removed.push(index)

      start = last
      continue
    }

    // Дошли до конца сегмента, а стоянка не набралась: с более позднего начала
    // времени осталось ещё меньше, проверять нечего
    if (end >= count) break

    start += 1
  }

  return removed
}

// Точки на привалах всех сегментов: [{ seg, index }] — в том же виде, в каком
// редактор удаляет пачку точек
export function findRestPoints(segments, options = {}) {
  const found = []

  ;(Array.isArray(segments) ? segments : []).forEach((points, seg) => {
    for (const index of findRestPointsInSegment(points, options)) {
      found.push({ seg, index })
    }
  })

  return found
}
