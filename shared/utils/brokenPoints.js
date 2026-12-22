// Поиск «битых» точек трека: последствия РЭБ и сбоев GPS, когда точка или
// несколько точек подряд «прыгают» далеко от реального маршрута.
//
// Модуль общий для сервера и клиента: редактор трека подсвечивает найденные
// кандидаты на карте, сервер при необходимости может посчитать то же самое.
// Функции чистые — ничего не меняют и не обращаются к DOM/базе.

// Порог скорости между соседними точками, м/с: 15 м/с — это 54 км/ч, быстрее
// пешком/на лыжах не ходят, а «прыжок» с такой скоростью — почти всегда сбой
export const DEFAULT_MAX_SPEED_MPS = 15
// Порог скачка между соседними точками, м
export const DEFAULT_MAX_JUMP_M = 300
// Длина группы выбросов: РЭБ обычно «уводит» не одну точку, а десятки подряд,
// а то и сотни (в реальных треках встречались группы по 150+ точек)
export const MAX_BROKEN_GROUP_LENGTH = 1000
// Сколько проходов делаем по сегменту: каждый следующий нужен, чтобы найти
// выбросы, которые стали видны после удаления предыдущих
const MAX_BROKEN_PASSES = 10

// Одиночный выброс: расстояние между соседями меньше трети суммы двух отрезков
const SPIKE_RATIO = 1 / 3
// Столько подряд идущих быстрых отрезков считаем реальным быстрым участком
const MIN_FAST_RUN = 5
// У реального быстрого участка путь почти совпадает с перемещением: трек не
// возвращается назад. Если «туда и обратно» — это уже выброс
const FAST_RUN_DIRECT_RATIO = 0.5
// Группа выбросов: точка после группы должна вернуться к треку — не дальше
// половины длины самого обхода
const GROUP_DIRECT_RATIO = 0.5

const EARTH_RADIUS_M = 6371008.8
const DEG_TO_RAD = Math.PI / 180

// Расстояние по большому кругу, м. Внутренняя функция: одноимённая есть в
// server/utils/photoGeo.ts, и экспорт отсюда попадал в авто-импорты с предупреждением
function haversineMeters(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * DEG_TO_RAD
  const dLon = (lon2 - lon1) * DEG_TO_RAD
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) ** 2

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)))
}

function distanceBetween(a, b) {
  return haversineMeters(a.lat, a.lon, b.lat, b.lon)
}

function clampNumber(value, fallback, min, max) {
  const number = Number(value)

  if (!Number.isFinite(number)) return fallback

  return Math.min(max, Math.max(min, number))
}

export function normalizeBrokenOptions(options = {}) {
  return {
    maxSpeedMps: clampNumber(options.maxSpeedMps, DEFAULT_MAX_SPEED_MPS, 0.5, 200),
    maxJumpM: clampNumber(options.maxJumpM, DEFAULT_MAX_JUMP_M, 10, 20000)
  }
}

// Отрезки сегмента: расстояние и скорость (если у обеих точек есть время)
function measureEdges(points) {
  const edges = []

  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]
    const next = points[index]
    const distance = distanceBetween(previous, next)
    const previousTime = Number.isFinite(previous.time) ? previous.time : null
    const nextTime = Number.isFinite(next.time) ? next.time : null
    let speed = null

    if (previousTime !== null && nextTime !== null) {
      const seconds = (nextTime - previousTime) / 1000

      if (seconds > 0) speed = distance / seconds
    }

    edges.push({ distance, speed })
  }

  return edges
}

// Реальный быстрый участок: много подряд идущих быстрых отрезков без возврата.
// Спуск на велосипеде или проезд на машине так и выглядят — их не трогаем
function markFastRuns(points, edges, maxSpeedMps, maxJumpM) {
  const legit = new Uint8Array(edges.length)
  let index = 0

  while (index < edges.length) {
    const speed = edges[index].speed
    // Скачок не может быть частью быстрого участка: машина и велосипед едут
    // непрерывно, поэтому длинный отрезок разрывает участок на части
    const fast = speed !== null && speed > maxSpeedMps && edges[index].distance <= maxJumpM

    if (!fast) {
      index += 1
      continue
    }

    let end = index

    while (end + 1 < edges.length) {
      const nextEdge = edges[end + 1]
      if (nextEdge.speed === null || nextEdge.speed <= maxSpeedMps) break
      if (nextEdge.distance > maxJumpM) break

      end += 1
    }

    const length = end - index + 1

    if (length >= MIN_FAST_RUN) {
      let path = 0

      for (let step = index; step <= end; step += 1) path += edges[step].distance

      const direct = distanceBetween(points[index], points[end + 1])

      // Трек шёл вперёд, а не вернулся туда же: это настоящее движение
      if (path > 0 && direct > maxJumpM && direct >= path * FAST_RUN_DIRECT_RATIO) {
        for (let step = index; step <= end; step += 1) legit[step] = 1
      }
    }

    index = end + 1
  }

  return legit
}

// Скорость «туда и обратно» правдоподобна: значит это реальный выход к вершине
// и возврат (или разворот), а не сбой, и трогать точки не нужно
function isPlausibleTrip(edgeOut, edgeBack, direct, maxSpeedMps, maxJumpM) {
  if (edgeOut.speed === null || edgeBack.speed === null) return false
  if (direct > maxJumpM) return false

  return edgeOut.speed <= maxSpeedMps && edgeBack.speed <= maxSpeedMps
}

// Точка в общем виде: сервер и его метрики работают с объектами { lon, lat, time },
// а редактор трека — с компактными массивами [lon, lat, ele, time]. Приводим оба
// вида к одному, чтобы поиск битых точек не зависел от формата вызывающего
function toTrackPoint(value) {
  if (Array.isArray(value)) {
    return {
      lon: Number(value[0]),
      lat: Number(value[1]),
      time: Number.isFinite(value[3]) ? Number(value[3]) : null
    }
  }

  return {
    lon: Number(value?.lon),
    lat: Number(value?.lat),
    time: Number.isFinite(value?.time) ? Number(value.time) : null
  }
}

// Индексы битых точек одного сегмента (0-based). Сегменты нумерует вызывающий:
// в редакторе точки плоского списка, на сервере — сегменты GPX.
// Точки можно передавать и массивами [lon, lat, ele, time], и объектами { lon, lat }
export function findBrokenPointsInSegment(points, options = {}) {
  const list = (Array.isArray(points) ? points : []).map(toTrackPoint)

  if (list.length < 3) return []

  const { maxSpeedMps, maxJumpM } = normalizeBrokenOptions(options)

  // Выбросы часто идут связкой, и после удаления одной группы соседний выброс
  // становится одиночным: проходим сегмент, пока находятся новые точки. Номера
  // возвращаются исходные — по ним редактор удаляет точки одним действием
  const broken = new Set()
  let alive = list.map((_, index) => index)

  for (let pass = 0; pass < MAX_BROKEN_PASSES; pass += 1) {
    const found = findBrokenIndices(
      alive.map((index) => list[index]),
      maxSpeedMps,
      maxJumpM,
      // Края трека проверяем только на первом проходе: после удаления крайней
      // точки «краем» становится обычная точка трека, и её трогать нельзя
      pass === 0
    )

    if (!found.length) break

    const removed = new Set(found)

    for (const index of found) broken.add(alive[index])

    alive = alive.filter((_, index) => !removed.has(index))

    if (alive.length < 3) break
  }

  return [...broken].sort((a, b) => a - b)
}

// Один проход по сегменту: индексы найденных выбросов (0-based)
function findBrokenIndices(list, maxSpeedMps, maxJumpM, withEnds) {
  const count = list.length
  const edges = measureEdges(list)
  const long = edges.map((edge) => edge.distance > maxJumpM)
  const fast = edges.map((edge) => edge.speed !== null && edge.speed > maxSpeedMps)
  const legit = markFastRuns(list, edges, maxSpeedMps, maxJumpM)

  // Отрезок подозрителен, если он длинный или быстрый, но не часть реального
  // быстрого участка
  function suspicious(index) {
    return !legit[index] && (long[index] || fast[index])
  }

  const broken = new Set()

  // (а) Одиночные выбросы: точка в стороне, соседи рядом друг с другом
  for (let index = 1; index < count - 1; index += 1) {
    if (!suspicious(index - 1) || !suspicious(index)) continue
    if (!long[index - 1] || !long[index]) continue

    const direct = distanceBetween(list[index - 1], list[index + 1])
    const path = edges[index - 1].distance + edges[index].distance

    if (direct >= path * SPIKE_RATIO) continue
    if (isPlausibleTrip(edges[index - 1], edges[index], direct, maxSpeedMps, maxJumpM)) continue

    broken.add(index)
  }

  // (б) Группы выбросов: скачок в сторону, несколько точек вне трека и
  // возвращение к исходной траектории. Внутри группы трек может «прыгать» ещё
  // несколько раз, а вернуться можно и скачком, поэтому концом группы считается
  // любая точка рядом с той, от которой трек ушёл. Настоящий обход так не
  // выглядит: у него нет скачка на входе, а если трек и вернулся туда же, то на
  // входе и выходе у него пешие скорости (isPlausibleTrip)
  for (let start = 1; start < count - 1; start += 1) {
    if (broken.has(start)) continue
    if (!suspicious(start - 1) || !long[start - 1]) continue

    const limit = Math.min(start + MAX_BROKEN_GROUP_LENGTH - 1, count - 2)

    for (let end = start; end <= limit; end += 1) {
      const direct = distanceBetween(list[start - 1], list[end + 1])
      if (direct > maxJumpM) continue

      let path = 0

      for (let step = start - 1; step <= end; step += 1) path += edges[step].distance

      // Группа из одной точки — тот же одиночный выброс, и порог у него тот же
      const ratio = end === start ? SPIKE_RATIO : GROUP_DIRECT_RATIO

      if (!(path > 0) || direct >= path * ratio) continue
      if (isPlausibleTrip(edges[start - 1], edges[end], direct, maxSpeedMps, maxJumpM)) continue

      for (let step = start; step <= end; step += 1) broken.add(step)

      start = end

      break
    }
  }

  // (в) Старт и конец: удаляем, только если точка явно далеко от остального
  // трека — рядом нет ни одной другой точки в пределах порога скачка
  function isFarFromNeighbours(index, from, to) {
    let nearest = Number.POSITIVE_INFINITY

    for (let other = from; other <= to; other += 1) {
      if (other === index) continue

      const distance = distanceBetween(list[index], list[other])
      if (distance < nearest) nearest = distance
    }

    return nearest > maxJumpM
  }

  if (withEnds) {
    if (long[0] && suspicious(0) && isFarFromNeighbours(0, 1, Math.min(count - 1, 20))) {
      broken.add(0)
    }

    const last = count - 1

    if (
      long[count - 2] &&
      suspicious(count - 2) &&
      isFarFromNeighbours(last, Math.max(0, count - 21), count - 2)
    ) {
      broken.add(last)
    }
  }

  return [...broken].sort((a, b) => a - b)
}

// Битые точки всех сегментов: [{ seg, index }]. Удобно для сервера и для
// проверок скриптами — редактор считает по сегментам пачками
export function findBrokenPoints(segments, options = {}) {
  const found = []

  ;(Array.isArray(segments) ? segments : []).forEach((points, seg) => {
    for (const index of findBrokenPointsInSegment(points, options)) {
      found.push({ seg, index })
    }
  })

  return found
}
