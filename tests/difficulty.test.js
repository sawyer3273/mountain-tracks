import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  DIFFICULTY_CONFIG,
  assessGpxDifficulty,
  assessTrackDifficulty,
  elevationScaleOfGpx
} from '../server/utils/trackDifficulty.js'
import {
  applyTrackListFilters,
  difficultyGradationText,
  difficultyLevelScoreRange,
  parseTrackListFilters,
  sortTracksByDifficulty
} from '../shared/utils/trackDifficulty.js'
import {
  difficultyColumnKeys,
  difficultyColumnsFromResult,
  emptyDifficultyColumns
} from '../server/utils/trackDifficultyStore.js'
import { steepProfileRuns } from '../app/utils/elevationProfile.js'

// Точки по прямой на север с шагом stepM: расстояние считается гаверсинусами,
// поэтому шаг 10 м даёт предсказуемую длину без сторонних библиотек
function linePoints({ steps, stepM = 10, eleOf = () => 1000 } = {}) {
  const points = []

  for (let i = 0; i <= steps; i++) {
    points.push({
      lat: 43 + (i * stepM) / 111194.9,
      lon: 42,
      ele: eleOf(i)
    })
  }

  return points
}

function gpxFromPoints(points, gpxAttrs = '', eleAttrs = '') {
  const body = points
    .map(
      (point) =>
        `<trkpt lat="${point.lat.toFixed(7)}" lon="${point.lon.toFixed(7)}">` +
        `<ele${eleAttrs}>${point.ele}</ele></trkpt>`
    )
    .join('')

  return `<?xml version="1.0"?><gpx version="1.1"${gpxAttrs}><trk><trkseg>${body}</trkseg></trk></gpx>`
}

test('сложность: плоский трек без перепада высоты не оценивается', () => {
  const result = assessTrackDifficulty(linePoints({ steps: 200, eleOf: () => 1000 }))

  assert.equal(result.status, 'no_relief')
  assert.equal(result.difficultyLevel, null)
  assert.equal(result.difficultyScore, null)
})

test('сложность: шумный ровный трек не получает завышенный набор', () => {
  const points = linePoints({
    steps: 300,
    eleOf: (i) => 1000 + (i % 2 === 0 ? 4 : -4)
  })
  const result = assessTrackDifficulty(points)

  assert.ok(result.ascentM <= 20, `набор ${result.ascentM} м на шуме ±4 м`)
  assert.ok(result.descentM <= 20, `сброс ${result.descentM} м на шуме ±4 м`)
  assert.ok(result.status === 'no_relief' || result.difficultyLevel === 'easy')
})

test('сложность: ровный подъём 3 км и 300 м — лёгкий', () => {
  const points = linePoints({ steps: 300, eleOf: (i) => 1000 + i })
  const result = assessTrackDifficulty(points)

  assert.equal(result.status, 'ok')
  assert.equal(result.difficultyLevel, 'easy')
  assert.ok(Math.abs(result.distanceKm - 3) < 0.02)
  assert.ok(Math.abs(result.ascentM - 300) <= 5)
  assert.ok(result.avgSlopePct > 9 && result.avgSlopePct < 11)
  assert.ok(result.maxSlopePct < 15)
  assert.equal(result.steepSharePct, 0)
  // Набор после сглаживания и гистерезиса может быть на пару метров меньше
  // номинальных 300 м, поэтому время по Нейсмиту проверяем с допуском
  assert.ok(
    Math.abs(result.estimatedTimeH - 1.25) <= 0.06,
    `оценка времени ${result.estimatedTimeH} ч`
  )
})

test('сложность: крутая стена 2 км и 1000 м получает высокий балл', () => {
  const points = linePoints({ steps: 200, eleOf: (i) => 1000 + i * 5 })
  const result = assessTrackDifficulty(points)

  assert.equal(result.status, 'ok')
  assert.ok(result.maxSlopePct > 40)
  assert.ok(result.steepSharePct > 80)
  assert.ok(result.difficultyScore > 20)
  assert.ok(['hard', 'extreme'].includes(result.difficultyLevel))
})

test('сложность: высота выше 2500 м добавляет надбавку', () => {
  const low = assessTrackDifficulty(linePoints({ steps: 400, eleOf: (i) => 500 + i }))
  const high = assessTrackDifficulty(linePoints({ steps: 400, eleOf: (i) => 3200 + i }))

  assert.equal(low.altitudeFlag, false)
  assert.equal(high.altitudeFlag, true)
  assert.ok(high.breakdown.altitudeBonus > 0)
  assert.ok(high.difficultyScore > low.difficultyScore + 3)
  assert.equal(high.ascentM, low.ascentM)
})

test('сложность: пила с шумом и выбросами не раздувает набор', () => {
  const points = linePoints({
    steps: 500,
    eleOf: (i) => 1000 + i * 0.6 + 5 * Math.sin(i / 7)
  })
  // Одиночные скачки GPS на плотных точках: +120 м и -150 м
  points[100] = { ...points[100], ele: points[100].ele + 120 }
  points[300] = { ...points[300], ele: points[300].ele - 150 }

  const result = assessTrackDifficulty(points)

  assert.equal(result.status, 'ok')
  // Без фильтра скачки добавили бы ~270 м, с фильтром набор близок к 300 м
  assert.ok(result.ascentM < 380, `набор ${result.ascentM} м`)
  assert.ok(result.maxElevationM < 1350, `максимум ${result.maxElevationM} м`)
  assert.ok(result.difficultyScore < 18)
})

test('сложность: сегменты считаются отдельно, разрыв не соединяется', () => {
  const first = linePoints({ steps: 200, eleOf: (i) => 1000 + i })
  const second = linePoints({ steps: 200, eleOf: () => 2000 })
  // Второй сегмент начинается далеко: 2 км по 200 м шага
  const shifted = second.map((point) => ({ ...point, lon: 43 }))

  const result = assessTrackDifficulty([first, shifted])

  assert.equal(result.status, 'ok')
  assert.ok(Math.abs(result.distanceKm - 4) < 0.05)
  assert.ok(result.ascentM < 250, `разрыв не должен давать набор, получили ${result.ascentM}`)
  assert.ok(Math.abs(result.maxElevationM - 2000) < 2)
})

test('сложность: дубли точек и нулевые шаги не ломают расчёт', () => {
  const points = linePoints({ steps: 150, eleOf: (i) => 1000 + i })
  points.splice(50, 0, { ...points[50] }, { ...points[50] })

  const result = assessTrackDifficulty(points)

  assert.equal(result.status, 'ok')
  assert.ok(Math.abs(result.distanceKm - 1.5) < 0.02)
  assert.ok(Number.isFinite(result.difficultyScore))
  assert.ok(Number.isFinite(result.maxSlopePct))
})

test('сложность: GPX без высоты и с нулевой высотой — нет данных', () => {
  const noEle = assessTrackDifficulty(linePoints({ steps: 200, eleOf: () => null }))
  const zero = assessTrackDifficulty(linePoints({ steps: 200, eleOf: () => 0 }))

  assert.equal(noEle.status, 'no_elevation')
  assert.equal(zero.status, 'no_elevation')
  assert.equal(noEle.difficultyLevel, null)
  assert.equal(zero.difficultyLevel, null)
})

test('сложность: короткий трек меньше 1 км не оценивается', () => {
  const result = assessTrackDifficulty(linePoints({ steps: 50, eleOf: (i) => 1000 + i }))

  assert.equal(result.status, 'too_short')
  assert.equal(result.difficultyLevel, null)
  assert.equal(result.difficultyScore, null)
})

test('сложность: футы в GPX переводятся в метры', () => {
  const feet = linePoints({ steps: 300, eleOf: (i) => (1000 + i) * 3.28084 })
  const gpx = gpxFromPoints(feet, ' units="feet"')

  assert.equal(elevationScaleOfGpx(gpx), 0.3048)
  const result = assessGpxDifficulty(gpx)

  assert.equal(result.status, 'ok')
  assert.ok(Math.abs(result.maxElevationM - 1300) < 2)
  assert.ok(Math.abs(result.ascentM - 300) <= 5)
})

test('сложность: конфиг коэффициентов меняет балл без правки логики', () => {
  const points = linePoints({ steps: 200, eleOf: (i) => 1000 + i * 5 })
  const base = assessTrackDifficulty(points)
  const softer = assessTrackDifficulty(points, {
    ...DIFFICULTY_CONFIG,
    steepShareCoefficient: 0
  })

  assert.ok(softer.difficultyScore < base.difficultyScore)
  assert.equal(softer.status, 'ok')
})

test('сложность: градация уровней совпадает с классификацией', () => {
  const text = difficultyGradationText()

  for (const piece of [
    'Лёгкий: до 10 б.',
    'Средний: 10–20 б.',
    'Сложный: 20–35 б.',
    'Очень сложный: выше 35 б.'
  ]) {
    assert.ok(text.includes(piece), `в градации нет «${piece}»: ${text}`)
  }
  assert.equal(difficultyLevelScoreRange('hard'), '20–35')
  assert.equal(difficultyLevelScoreRange('extreme'), 'выше 35')
})

test('фильтры списка: сложность, диапазоны и сортировка', () => {
  const filters = parseTrackListFilters({
    difficulty: 'easy,medium,bad',
    sort: 'difficulty_desc',
    distanceMin: '5',
    distanceMax: '20',
    ascentMin: '100',
    ascentMax: '1000'
  })

  assert.deepEqual(filters.difficulty, ['easy', 'medium'])
  const tracks = [
    { id: 'a', difficultyLevel: 'easy', difficultyScore: 4, distanceKm: 6, ascentM: 200 },
    { id: 'b', difficultyLevel: 'medium', difficultyScore: 14, distanceKm: 12, ascentM: 500 },
    { id: 'c', difficultyLevel: 'hard', difficultyScore: 28, distanceKm: 15, ascentM: 900 },
    { id: 'd', difficultyLevel: null, difficultyScore: null, distanceKm: 8, ascentM: 300 }
  ]

  assert.deepEqual(
    applyTrackListFilters(tracks, filters).map((track) => track.id),
    ['b', 'a']
  )
  assert.deepEqual(
    applyTrackListFilters(tracks, { ...parseTrackListFilters({}), difficulty: ['hard'] }).map(
      (track) => track.id
    ),
    ['c']
  )
  assert.deepEqual(
    sortTracksByDifficulty(tracks, 'asc').map((track) => track.id),
    ['a', 'b', 'c', 'd']
  )
  assert.deepEqual(
    sortTracksByDifficulty(tracks, 'desc').map((track) => track.id),
    ['c', 'b', 'a', 'd']
  )
})

test('сложность: колонки БД заполняются только при статусе ok', () => {
  const ok = difficultyColumnsFromResult(
    {
      status: 'ok',
      difficultyScore: 12.34,
      difficultyLevel: 'medium',
      maxElevationM: 1234.5,
      minElevationM: 100,
      avgSlopePct: 8.5,
      maxSlopePct: 21,
      steepSharePct: 4,
      steepShare35Pct: 1,
      steepDescentSharePct: 2,
      estimatedTimeH: 3.5,
      difficultyVersion: 1
    },
    '2026-01-01T00:00:00.000Z'
  )

  assert.equal(ok.difficultyStatus, 'ok')
  assert.equal(ok.difficultyScore, 12.34)
  assert.equal(ok.difficultyLevel, 'medium')
  assert.equal(ok.steepSharePct, 4)
  assert.equal(ok.difficultyUpdatedAt, '2026-01-01T00:00:00.000Z')

  const skipped = difficultyColumnsFromResult(
    { status: 'too_short', difficultyVersion: 1 },
    '2026-01-01T00:00:00.000Z'
  )

  assert.equal(skipped.difficultyStatus, 'too_short')
  assert.equal(skipped.difficultyScore, null)
  assert.equal(skipped.difficultyLevel, null)
  assert.equal(skipped.difficultyUpdatedAt, '2026-01-01T00:00:00.000Z')
  assert.deepEqual(difficultyColumnKeys().slice().sort(), Object.keys(emptyDifficultyColumns()).sort())
})

test('сложность: крутые участки профиля подсвечиваются по общему порогу', () => {
  const climb = []
  const flat = []

  for (let i = 0; i <= 60; i++) {
    const distanceKm = i * 0.01
    const elevationM = i <= 30 ? 1000 + i * 3 : 1000 + 30 * 3

    climb.push({ distanceKm, elevationM, segmentIndex: 0 })
    flat.push({ distanceKm, elevationM: 1000, segmentIndex: 0 })
  }

  const runs = steepProfileRuns(climb)

  assert.ok(runs.length >= 1)
  assert.ok(runs[0].length >= 2)
  assert.deepEqual(steepProfileRuns(flat), [])
})

// Реальные GPX из data/ в репозиторий не коммитятся: если файлов нет (чистый
// клон или CI), проверка пропускается. Локально — 3 характерных трека проекта
const REAL_GPX = [
  'data/tracks/7460d661-5c30-41b8-90b0-af81e03b7906/4e549aaa-8482-482c-af55-6664b9f0d0e7.gpx',
  'data/tracks/7460d661-5c30-41b8-90b0-af81e03b7906/21ab7c1d-e66d-49ac-a58c-587eecb03cca.gpx',
  'data/tracks/7460d661-5c30-41b8-90b0-af81e03b7906/fedeccc1-0429-4119-b7f1-85b8994d0035.gpx'
].filter((path) => existsSync(resolve(path)))

test(
  'сложность: реальные GPX проекта считаются без ошибок',
  { skip: REAL_GPX.length < 3 && 'реальных GPX из data/ нет' },
  () => {
    for (const path of REAL_GPX) {
      const result = assessGpxDifficulty(readFileSync(resolve(path), 'utf8'))

      assert.equal(result.status, 'ok', path)
      assert.ok(result.distanceKm > 1, path)
      assert.ok(result.ascentM >= 0 && result.descentM >= 0, path)
      assert.ok(Number.isFinite(result.difficultyScore), path)
      assert.ok(['easy', 'medium', 'hard', 'extreme'].includes(result.difficultyLevel), path)
      assert.ok(result.maxSlopePct >= 0, path)
    }
  }
)

