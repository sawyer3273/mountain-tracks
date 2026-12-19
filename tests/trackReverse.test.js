import test from 'node:test'
import assert from 'node:assert/strict'
import { appendReverseSegments } from '../server/utils/trackReverse.js'

// Точки в формате редактора: [lon, lat, ele, time]
function pt(lon, lat, ele = null, time = null) {
  return [lon, lat, ele, time]
}

test('обратный путь: точка разворота посередине и не дублируется', () => {
  const segments = [
    [
      pt(37.1, 44.1, 100, Date.UTC(2026, 6, 1, 8, 0)),
      pt(37.2, 44.2, 200, Date.UTC(2026, 6, 1, 8, 30)),
      pt(37.3, 44.3, 300, Date.UTC(2026, 6, 1, 9, 0))
    ]
  ]

  const result = appendReverseSegments(segments)

  assert.equal(result.originalPointCount, 3)
  assert.equal(result.appendedPointCount, 2)
  assert.equal(result.segments.length, 2)

  const [outbound, back] = result.segments
  // Прямой путь не тронут: время и высоты на месте
  assert.deepEqual(outbound, segments[0])

  // Обратный путь: P2, P1 — без точки разворота P3, время пустое, высоты скопированы
  assert.deepEqual(back, [pt(37.2, 44.2, 200, null), pt(37.1, 44.1, 100, null)])
  // Старт и финиш совпадают
  assert.deepEqual(
    [result.segments[0][0][0], result.segments[0][0][1]],
    [result.segments[1][1][0], result.segments[1][1][1]]
  )
})

test('обратный путь: несколько сегментов разворачиваются в обратном порядке', () => {
  const segments = [
    [pt(37.1, 44.1), pt(37.2, 44.2)],
    [pt(37.4, 44.4), pt(37.5, 44.5), pt(37.6, 44.6)]
  ]

  const result = appendReverseSegments(segments)

  assert.equal(result.segments.length, 4)
  // Возврат идёт от последнего сегмента к первому
  assert.deepEqual(result.segments[2], [pt(37.5, 44.5, null, null), pt(37.4, 44.4, null, null)])
  assert.deepEqual(result.segments[3], [pt(37.2, 44.2, null, null), pt(37.1, 44.1, null, null)])
  assert.equal(result.originalPointCount, 5)
  assert.equal(result.appendedPointCount, 4)
})

test('обратный путь: сегмент из двух точек возвращается целиком', () => {
  // Без точки разворота в начале возврата осталась бы одна точка, а её GPX-разбор
  // треком не считает — маршрут «туда и обратно» потерял бы возврат
  const segments = [[pt(37.1, 44.1, 100), pt(37.2, 44.2, 200)]]

  const result = appendReverseSegments(segments)

  assert.equal(result.segments.length, 2)
  assert.deepEqual(result.segments[1], [pt(37.2, 44.2, 200, null), pt(37.1, 44.1, 100, null)])
})

test('обратный путь: пустой и слишком короткий трек не разворачивается', () => {
  assert.equal(appendReverseSegments([]), null)
  assert.equal(appendReverseSegments(null), null)
  assert.equal(appendReverseSegments([[pt(37.1, 44.1)]]), null)
  assert.equal(appendReverseSegments([[pt(37.1, 44.1), [Number.NaN, 44.2]]]), null)
})

test('обратный путь: битые точки отбрасываются, высота без времени остаётся', () => {
  const segments = [
    [pt(37.1, 44.1, 100), [Number.NaN, 44.2, 1], pt(37.3, 44.3, null), pt(37.4, 44.4, 400)]
  ]

  const result = appendReverseSegments(segments)

  assert.equal(result.originalPointCount, 3)
  assert.equal(result.segments[0].length, 3)
  assert.deepEqual(result.segments[1], [
    pt(37.3, 44.3, null, null),
    pt(37.1, 44.1, 100, null)
  ])
})

test('обратный путь: длина возврата равна длине прямого пути', () => {
  const segments = [
    [pt(37.1, 44.1), pt(37.2, 44.2), pt(37.25, 44.22)],
    [pt(37.4, 44.4), pt(37.5, 44.45)]
  ]
  const distance = (points) =>
    points.slice(1).reduce((sum, point, index) => {
      const prev = points[index]
      return sum + Math.hypot(point[0] - prev[0], point[1] - prev[1])
    }, 0)

  const result = appendReverseSegments(segments)
  const outbound = segments.reduce((sum, points) => sum + distance(points), 0)
  const back = result.segments.slice(segments.length).reduce((sum, points) => sum + distance(points), 0)

  assert.ok(Math.abs(outbound - back) < 1e-9)
})
