import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_MAX_JUMP_M,
  DEFAULT_MAX_SPEED_MPS,
  findBrokenPoints,
  findBrokenPointsInSegment,
  normalizeBrokenOptions
} from '../shared/utils/brokenPoints.js'

// Точка со временем: метры к востоку и северу от базовой точки, время — в секундах.
// 1 градус широты — 111 195 м (радиус Земли в модуле), долгота короче на cos(широты)
const BASE_LON = 35.2
const BASE_LAT = 44.9
const M_PER_DEG_LAT = 111194.93
const M_PER_DEG_LON = M_PER_DEG_LAT * Math.cos((BASE_LAT * Math.PI) / 180)
const pt = (east, north, second) => [
  BASE_LON + east / M_PER_DEG_LON,
  BASE_LAT + north / M_PER_DEG_LAT,
  null,
  second * 1000
]

// Пеший участок на месте: точка в секунду, шаг 1 м на восток
const walk = (count, east = 0, north = 0, second = 0) =>
  Array.from({ length: count }, (_, index) => pt(east + index, north, second + index))

test('пороги поиска: по умолчанию 15 м/с и 300 м, значения поджимаются', () => {
  assert.deepEqual(normalizeBrokenOptions(), {
    maxSpeedMps: DEFAULT_MAX_SPEED_MPS,
    maxJumpM: DEFAULT_MAX_JUMP_M
  })
  assert.deepEqual(normalizeBrokenOptions({ maxSpeedMps: 'abc', maxJumpM: undefined }), {
    maxSpeedMps: DEFAULT_MAX_SPEED_MPS,
    maxJumpM: DEFAULT_MAX_JUMP_M
  })
  assert.deepEqual(normalizeBrokenOptions({ maxSpeedMps: 0, maxJumpM: 1 }), {
    maxSpeedMps: 0.5,
    maxJumpM: 10
  })
})

test('короткий сегмент и ровная пешая прогулка — выбросов нет', () => {
  assert.deepEqual(findBrokenPointsInSegment([]), [])
  assert.deepEqual(findBrokenPointsInSegment([pt(0, 0, 0), pt(1, 0, 1)]), [])
  assert.deepEqual(findBrokenPointsInSegment(walk(20)), [])
})

test('одиночный выброс далеко в стороне — найден', () => {
  const points = [...walk(10), pt(10, 1500, 10), pt(11, 0, 11)]

  assert.deepEqual(findBrokenPointsInSegment(points), [10])
})

test('реальный быстрый участок (проезд на машине) не трогаем', () => {
  const points = [...walk(10)]

  // 40 отрезков по 30 м за секунду: 108 км/ч, но без скачков и без возврата
  for (let step = 1; step <= 40; step += 1) points.push(pt(9 + 30 * step, 0, 9 + step))

  assert.deepEqual(findBrokenPointsInSegment(points), [])
})

test('группа из нескольких точек подряд со скачками — удаляется вся', () => {
  // Трек ушёл на 2 км, оттуда сразу на 50 км и вернулся к месту, откуда ушёл
  const points = [...walk(10), pt(0, 2000, 60), pt(0, 50000, 61), pt(4, 0, 62), pt(5, 0, 63)]

  assert.deepEqual(findBrokenPointsInSegment(points), [10, 11])
})

test('длинная группа выбросов: скачок, быстрая «езда» на 40 км и возврат скачком', () => {
  // Как последствия РЭБ: трек уводит за 40 км, там он «едет» 30 м/с, а потом
  // одним скачком возвращается почти туда же, где ушёл с маршрута
  const points = [...walk(10)]
  const start = points.length

  points.push(pt(0, 40000, 1500))

  for (let step = 1; step <= 120; step += 1) points.push(pt(30 * step, 40000, 1500 + step))

  points.push(pt(5, 0, 3000))
  points.push(pt(6, 0, 3001))

  const expected = Array.from({ length: 121 }, (_, index) => start + index)

  assert.deepEqual(findBrokenPointsInSegment(points), expected)
})

test('выброс-связка: вторая точка становится выбросом только после удаления первой', () => {
  // Первая точка в 2 км, вторая ещё в 50 км дальше, а трек возвращается на 470 м
  // вперёд от места, где ушёл: порог скачка не проходит, поэтому одной группой
  // они не считаются — зато после удаления дальней точки ближняя видна как выброс
  const points = [...walk(10), pt(0, 2000, 56), pt(0, 50000, 1000), pt(478, 0, 1143), pt(479, 0, 1144)]

  assert.deepEqual(findBrokenPointsInSegment(points), [10, 11])
})

test('реальный выход к вершине и возврат с паузами не трогаем', () => {
  // Ушёл на 400 м на север за 8 минут (потеря сигнала), походил там и вернулся
  // на 300 м южнее за следующие 8 минут: скачки медленные, а возврат — рядом
  const points = [
    ...walk(10),
    pt(9, 400, 500),
    pt(10, 400, 501),
    pt(11, 400, 502),
    pt(12, 100, 1000),
    pt(13, 100, 1001),
    pt(14, 100, 1002)
  ]

  assert.deepEqual(findBrokenPointsInSegment(points), [])
})

test('редкий трек с точками через 500 м не удаляется целиком: снимаются только края', () => {
  const sparse = [0, 1, 2, 3, 4].map((index) => pt(500 * index, 0, 500 * index))

  assert.deepEqual(findBrokenPointsInSegment(sparse), [0, 4])
})

test('поиск по сегментам возвращает номера сегментов', () => {
  const clean = walk(10)
  const broken = [...walk(10), pt(10, 1500, 10), pt(11, 0, 11)]

  assert.deepEqual(findBrokenPoints([clean, broken]), [{ seg: 1, index: 10 }])
  assert.deepEqual(findBrokenPoints([clean]), [])
})
