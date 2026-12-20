import test from 'node:test'
import assert from 'node:assert/strict'

import {
  MAX_TRACK_SPLITS,
  SPLIT_NAME_MAX_LENGTH,
  buildTrackDistanceIndex,
  defaultSplitPartName,
  isSplitPositionAllowed,
  nearestSplitPoint,
  nearestSplitPointByDistance,
  splitPartStats,
  splitTrackSegments,
  trackDistanceAtPosition
} from '../shared/utils/trackSplit.js'

const pt = (lon, lat, ele = null, time = null) => [lon, lat, ele, time]

test('разделение трека: одна граница дублируется в обеих частях', () => {
  const segments = [[pt(37.1, 44.1), pt(37.2, 44.2), pt(37.3, 44.3)]]

  const result = splitTrackSegments(segments, [{ segment: 0, index: 1 }])

  assert.equal(result.ok, true)
  assert.equal(result.parts.length, 2)
  assert.equal(result.parts[0].pointCount, 2)
  assert.equal(result.parts[1].pointCount, 2)
  assert.deepEqual(result.parts[0].segments, [[pt(37.1, 44.1), pt(37.2, 44.2)]])
  assert.deepEqual(result.parts[1].segments, [[pt(37.2, 44.2), pt(37.3, 44.3)]])
})

test('разделение трека: несколько границ идут по порядку и не зависят от порядка входа', () => {
  const segments = [[pt(37.1, 44.1), pt(37.2, 44.2), pt(37.3, 44.3), pt(37.4, 44.4), pt(37.5, 44.5)]]

  const result = splitTrackSegments(segments, [
    { segment: 0, index: 3 },
    { segment: 0, index: 1 }
  ])

  assert.equal(result.ok, true)
  assert.equal(result.parts.length, 3)
  assert.deepEqual(
    result.parts.map((part) => part.segments[0]),
    [
      [pt(37.1, 44.1), pt(37.2, 44.2)],
      [pt(37.2, 44.2), pt(37.3, 44.3), pt(37.4, 44.4)],
      [pt(37.4, 44.4), pt(37.5, 44.5)]
    ]
  )
  assert.deepEqual(result.parts.map((part) => part.pointCount), [2, 3, 2])
})

test('разделение трека: нечисловые и пустые границы отклоняются', () => {
  const segments = [[pt(37.1, 44.1), pt(37.2, 44.2), pt(37.3, 44.3)]]

  assert.equal(splitTrackSegments(segments, []).ok, false)
  assert.equal(splitTrackSegments(segments, [{ segment: 0, index: 0 }]).ok, false)
  assert.equal(splitTrackSegments(segments, [{ segment: 0, index: 2 }]).ok, false)
  assert.equal(splitTrackSegments(segments, [{ segment: 0, index: -1 }]).ok, false)
  assert.equal(splitTrackSegments(segments, [{ segment: 0, index: 1.5 }]).ok, false)
  assert.equal(splitTrackSegments(segments, [{ segment: 0, index: '1' }]).ok, false)
  assert.equal(splitTrackSegments(segments, [{ segment: 1, index: 1 }]).ok, false)
  assert.equal(splitTrackSegments(segments, [{ index: 1 }]).ok, false)
  assert.equal(isSplitPositionAllowed(segments, { segment: 0, index: 1 }), true)
  assert.equal(isSplitPositionAllowed(segments, { segment: 0, index: 0 }), false)
})

test('разделение трека: повторная граница и превышение лимита отклоняются', () => {
  const segments = [[pt(37.1, 44.1), pt(37.2, 44.2), pt(37.3, 44.3), pt(37.4, 44.4)]]

  assert.equal(
    splitTrackSegments(segments, [
      { segment: 0, index: 1 },
      { segment: 0, index: 1 }
    ]).ok,
    false
  )

  const many = Array.from({ length: MAX_TRACK_SPLITS + 1 }, () => ({ segment: 0, index: 1 }))
  const result = splitTrackSegments(segments, many)
  assert.equal(result.ok, false)
  assert.match(result.error, /частей/)
})

test('разделение трека: граница в составном треке сохраняет структуру сегментов', () => {
  const first = [pt(37.1, 44.1), pt(37.2, 44.2), pt(37.3, 44.3)]
  const second = [pt(37.4, 44.4), pt(37.5, 44.5), pt(37.6, 44.6), pt(37.7, 44.7)]
  const result = splitTrackSegments([first, second], [{ segment: 1, index: 2 }])

  assert.equal(result.ok, true)
  assert.equal(result.parts.length, 2)
  assert.equal(result.parts[0].segments.length, 2)
  assert.deepEqual(result.parts[0].segments[0], first)
  assert.deepEqual(result.parts[0].segments[1], second.slice(0, 3))
  assert.equal(result.parts[1].segments.length, 1)
  assert.deepEqual(result.parts[1].segments[0], second.slice(2))
  assert.equal(result.parts[0].pointCount, 6)
  assert.equal(result.parts[1].pointCount, 2)
})

test('разделение трека: границы в разных сегментах дают три части', () => {
  const first = [pt(37.1, 44.1), pt(37.2, 44.2), pt(37.3, 44.3)]
  const second = [pt(37.4, 44.4), pt(37.5, 44.5), pt(37.6, 44.6)]
  const result = splitTrackSegments([first, second], [
    { segment: 1, index: 1 },
    { segment: 0, index: 1 }
  ])

  assert.equal(result.ok, true)
  assert.equal(result.parts.length, 3)
  assert.deepEqual(result.parts[0].segments, [[first[0], first[1]]])
  assert.deepEqual(result.parts[1].segments, [[first[1], first[2]], [second[0], second[1]]])
  assert.deepEqual(result.parts[2].segments, [[second[1], second[2]]])
})

test('разделение трека: атрибуты точек и лишние поля сохраняются', () => {
  const extra = { source: 'gpx' }
  const points = [
    [37.1, 44.1, 100, 1000, extra],
    [37.2, 44.2, 150, 2000, extra],
    [37.3, 44.3, 120, 3000, extra]
  ]
  const result = splitTrackSegments([points], [{ segment: 0, index: 1 }])

  assert.equal(result.ok, true)
  assert.deepEqual(result.parts[0].segments[0], [points[0], points[1]])
  assert.deepEqual(result.parts[1].segments[0], [points[1], points[2]])
  assert.equal(result.parts[0].segments[0][1][2], 150)
  assert.equal(result.parts[1].segments[0][0][3], 2000)
  assert.equal(result.parts[1].segments[0][0][4], extra)
})

test('разделение трека: трек из двух точек и сегмент с нечисловой границей не делятся', () => {
  const twoPoints = [[pt(37.1, 44.1), pt(37.2, 44.2)]]

  assert.equal(splitTrackSegments(twoPoints, [{ segment: 0, index: 1 }]).ok, false)

  const badBoundary = [[pt(37.1, 44.1), [Number.NaN, 44.2], pt(37.3, 44.3)]]
  assert.equal(splitTrackSegments(badBoundary, [{ segment: 0, index: 1 }]).ok, false)
  assert.equal(nearestSplitPoint(badBoundary, 44.2, 37.2), null)
})

test('расстояния от старта: индекс растёт, позиция переводится в метры', () => {
  const segments = [
    [pt(37.1, 44.1), pt(37.2, 44.2), pt(37.3, 44.3)],
    [pt(37.4, 44.4), pt(37.5, 44.5)]
  ]
  const index = buildTrackDistanceIndex(segments)

  assert.ok(index.totalM > 0)
  assert.equal(trackDistanceAtPosition(index, { segment: 0, index: 0 }), 0)
  const first = trackDistanceAtPosition(index, { segment: 0, index: 1 })
  const second = trackDistanceAtPosition(index, { segment: 0, index: 2 })
  const third = trackDistanceAtPosition(index, { segment: 1, index: 0 })

  assert.ok(first > 0 && second > first)
  assert.equal(third, second)
  assert.equal(trackDistanceAtPosition(index, { segment: 1, index: 5 }), null)
})

test('ближайшая точка для разреза не попадает на концы сегментов', () => {
  const segments = [[pt(37.1, 44.1), pt(37.2, 44.2), pt(37.3, 44.3)]]

  const nearStart = nearestSplitPoint(segments, 44.1, 37.1)
  const nearEnd = nearestSplitPoint(segments, 44.3, 37.3)

  assert.deepEqual(nearStart.position, { segment: 0, index: 1 })
  assert.deepEqual(nearEnd.position, { segment: 0, index: 1 })
  assert.ok(nearStart.distanceM > 0)

  const byDistance = nearestSplitPointByDistance(segments, 0)
  assert.deepEqual(byDistance.position, { segment: 0, index: 1 })
  assert.ok(byDistance.trackDistanceM > 0)
})

test('статистика части: дистанция, набор, спуск и время', () => {
  const segments = [[
    pt(37.1, 44.1, 100, 0),
    pt(37.2, 44.2, 200, 60000),
    pt(37.3, 44.3, 180, 120000)
  ]]
  const stats = splitPartStats(segments)

  assert.ok(stats.distanceKm > 0)
  assert.equal(stats.ascentM, 100)
  assert.equal(stats.descentM, 20)
  assert.equal(stats.durationMin, 2)
  assert.equal(stats.pointCount, 3)
  assert.equal(splitPartStats([[pt(37.1, 44.1)]]).durationMin, null)
})

test('названия частей по умолчанию не длиннее лимита', () => {
  assert.equal(defaultSplitPartName('Поход', 0), 'Поход — часть 1')
  assert.equal(defaultSplitPartName('', 2), 'Часть 3')
  assert.ok(defaultSplitPartName('x'.repeat(300), 0).length <= SPLIT_NAME_MAX_LENGTH)
})

