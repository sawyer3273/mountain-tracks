import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_REST_MINUTES,
  DEFAULT_REST_RADIUS_M,
  REST_MINUTES_MAX,
  REST_MINUTES_MIN,
  REST_RADIUS_MAX_M,
  REST_RADIUS_MIN_M,
  findRestPoints,
  findRestPointsInSegment,
  normalizeRestOptions
} from '../shared/utils/restPoints.js'

const MIN = 60000
// Точка со временем: координаты и миллисекунды (null — времени нет)
const pt = (lon, lat, time = null) => [lon, lat, null, time]
// Сдвиг на север на meters метров: 1 градус широты — 111 320 м
const north = (meters) => meters / 111320
const BASE = [37.5, 43.0]

test('параметры очистки: по умолчанию 5 минут и 100 метров, границы поджимаются', () => {
  assert.deepEqual(normalizeRestOptions(), {
    minutes: DEFAULT_REST_MINUTES,
    radiusM: DEFAULT_REST_RADIUS_M
  })
  assert.deepEqual(normalizeRestOptions({ minutes: 12, radiusM: 250 }), {
    minutes: 12,
    radiusM: 250
  })
  assert.deepEqual(normalizeRestOptions({ minutes: ' 7 ', radiusM: '150' }), {
    minutes: 7,
    radiusM: 150
  })
  // пустое и битое — значения по умолчанию, выход за границы — ближайшая граница
  assert.deepEqual(normalizeRestOptions({ minutes: '', radiusM: 'abc' }), {
    minutes: DEFAULT_REST_MINUTES,
    radiusM: DEFAULT_REST_RADIUS_M
  })
  assert.deepEqual(normalizeRestOptions({ minutes: 0, radiusM: 1 }), {
    minutes: REST_MINUTES_MIN,
    radiusM: REST_RADIUS_MIN_M
  })
  assert.deepEqual(normalizeRestOptions({ minutes: 9999, radiusM: 999999 }), {
    minutes: REST_MINUTES_MAX,
    radiusM: REST_RADIUS_MAX_M
  })
})

test('привал дольше 5 минут: остаются первая и последняя точки, промежуточные удаляются', () => {
  // 6 точек на одном месте, по минуте между ними: ровно 5 минут
  const points = [0, 1, 2, 3, 4, 5].map((minute) => pt(...BASE, minute * MIN))

  assert.deepEqual(findRestPointsInSegment(points), [1, 2, 3, 4])
})

test('привал короче порога не трогаем', () => {
  const points = [0, 1, 2, 3, 4].map((minute) => pt(...BASE, minute * MIN))

  assert.deepEqual(findRestPointsInSegment(points), [])
})

test('порог времени задаётся параметром', () => {
  const points = [0, 1, 2, 3, 4].map((minute) => pt(...BASE, minute * MIN))

  assert.deepEqual(findRestPointsInSegment(points, { minutes: 4 }), [1, 2, 3])
  // 10 минут тоже не хватает: стоянка всего 4 минуты
  assert.deepEqual(findRestPointsInSegment(points, { minutes: 10 }), [])
})

test('радиус задаётся параметром и ограничивает стоянку', () => {
  // Каждую минуту трек сдвигается на 50 м на север: 0, 50, 100, 150, 200, 250 м
  const points = [0, 1, 2, 3, 4, 5].map((minute) =>
    pt(BASE[0], BASE[1] + north(minute * 50), minute * MIN)
  )

  // В радиусе 90 м — не больше двух точек и одной минуты: привала нет
  assert.deepEqual(findRestPointsInSegment(points, { minutes: 2, radiusM: 90 }), [])
  // В радиусе 210 м — пять точек (0…200 м) и 4 минуты: остаются крайние
  assert.deepEqual(findRestPointsInSegment(points, { minutes: 2, radiusM: 210 }), [1, 2, 3])
  // В радиусе 300 м — весь отрезок: остаются первая и последняя точки
  assert.deepEqual(findRestPointsInSegment(points, { minutes: 2, radiusM: 300 }), [1, 2, 3, 4])
})

test('две стоянки в одном сегменте чистятся независимо, между ними трек идёт', () => {
  const points = [
    ...[0, 1, 2, 3, 4, 5, 6].map((minute) => pt(...BASE, minute * MIN)),
    // ушли на 200 м и встали там ещё на 6 минут
    ...Array.from({ length: 7 }, (_, index) =>
      pt(BASE[0], BASE[1] + north(200), (7 + index) * MIN)
    )
  ]

  assert.deepEqual(findRestPointsInSegment(points), [1, 2, 3, 4, 5, 8, 9, 10, 11, 12])
})

test('если весь сегмент — привал, остаются две точки', () => {
  const points = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((minute) => pt(...BASE, minute * MIN))
  const removed = findRestPointsInSegment(points)

  assert.equal(removed.length, points.length - 2)
  assert.deepEqual(removed, [1, 2, 3, 4, 5, 6, 7, 8])
})

test('точки без времени не трогаем, стоянка через них обрывается', () => {
  // Ручной трек: времени нет вовсе
  assert.deepEqual(findRestPointsInSegment([pt(...BASE), pt(...BASE), pt(...BASE)]), [])

  // Привал, у одной из точек которого время потеряно
  const points = [
    pt(...BASE, 0),
    pt(...BASE, 1 * MIN),
    pt(...BASE, 2 * MIN),
    pt(...BASE, null),
    pt(...BASE, 4 * MIN),
    pt(...BASE, 5 * MIN),
    pt(...BASE, 6 * MIN)
  ]

  assert.deepEqual(findRestPointsInSegment(points), [])
})

test('точки всех сегментов возвращаются парами seg + index', () => {
  const segments = [
    [0, 1, 2, 3, 4, 5].map((minute) => pt(...BASE, minute * MIN)),
    [pt(...BASE, 0)],
    [0, 1, 2, 3, 4, 5].map((minute) => pt(BASE[0] + 0.01, BASE[1], minute * MIN))
  ]

  assert.deepEqual(findRestPoints(segments), [
    { seg: 0, index: 1 },
    { seg: 0, index: 2 },
    { seg: 0, index: 3 },
    { seg: 0, index: 4 },
    { seg: 2, index: 1 },
    { seg: 2, index: 2 },
    { seg: 2, index: 3 },
    { seg: 2, index: 4 }
  ])
})
