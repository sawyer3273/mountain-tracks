import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SPEED_BINS,
  buildComparePath,
  buildSummaryRows,
  compareDelta,
  compareElevationBands,
  compareSlopeBins,
  compareSpeedBins,
  speedBinKey,
  trackRefFromInput
} from '../shared/utils/trackCompare.js'
import { computeTrackPace } from '../server/utils/trackPace.js'

// GPX по прямой на север: шаг stepM метров, шаг времени stepSeconds секунд.
// Расстояние считается гаверсинусами, поэтому шаг в градусах — как в
// tests/trackAnalytics.test.js
function buildGpx({
  steps,
  stepM = 100,
  stepSeconds = 60,
  pauseAt = -1,
  pauseSeconds = 0,
  withTime = true
} = {}) {
  const base = Date.UTC(2024, 6, 1, 8, 0, 0)
  const points = []

  for (let i = 0; i <= steps; i++) {
    const lat = (43 + (i * stepM) / 111194.9).toFixed(7)
    const extra = pauseAt >= 0 && i > pauseAt ? pauseSeconds : 0
    const time = withTime
      ? `<time>${new Date(base + (i * stepSeconds + extra) * 1000).toISOString()}</time>`
      : ''

    points.push(`<trkpt lat="${lat}" lon="42.0000000"><ele>${1000 + i}</ele>${time}</trkpt>`)
  }

  return `<?xml version="1.0"?><gpx><trk><trkseg>${points.join('')}</trkseg></trk></gpx>`
}

test('сравнение: корзины скорости по 0,5 км/ч до «≥ 5 км/ч»', () => {
  assert.equal(SPEED_BINS.length, 10)
  assert.equal(SPEED_BINS[0].key, '0.5-1')
  assert.equal(SPEED_BINS[0].label, '0,5–1 км/ч')
  assert.equal(SPEED_BINS[SPEED_BINS.length - 1].key, 'ge-5')
  assert.equal(SPEED_BINS[SPEED_BINS.length - 1].label, '≥ 5 км/ч')

  assert.equal(speedBinKey(0.6), '0.5-1')
  assert.equal(speedBinKey(1), '1-1.5')
  assert.equal(speedBinKey(4.9), '4.5-5')
  assert.equal(speedBinKey(5), 'ge-5')
  assert.equal(speedBinKey(12), 'ge-5')
  assert.equal(speedBinKey(null), null)
})

test('сравнение: разница A − B и проценты от B', () => {
  assert.deepEqual(compareDelta(12, 10), { diff: 2, pct: 20 })
  assert.deepEqual(compareDelta(8, 10), { diff: -2, pct: -20 })
  assert.deepEqual(compareDelta(10, 10), { diff: 0, pct: 0 })
  // Ноль в B: процент не считается, чтобы не делить на ноль
  assert.deepEqual(compareDelta(5, 0), { diff: 5, pct: null })
  // Нет значения — нет и разницы
  assert.deepEqual(compareDelta(null, 10), { diff: null, pct: null })
})

test('сравнение: сводка отмечает лучшую сторону по времени и скорости', () => {
  const trackA = { distanceKm: 10, ascentM: 500, movingTimeMin: 100, maxElevationM: 1000 }
  const trackB = { distanceKm: 12, ascentM: 400, movingTimeMin: 120, maxElevationM: null }
  const rows = buildSummaryRows(trackA, trackB, { avgSpeedKmh: 5 }, null)
  const row = (key) => rows.find((item) => item.key === key)

  assert.equal(row('distanceKm').diff, -2)
  assert.equal(row('distanceKm').winner, null)
  assert.equal(row('ascentM').diff, 100)

  // Быстрее A по времени — «лучше» его сторона
  assert.equal(row('movingTimeMin').winner, 'a')
  assert.equal(row('movingTimeMin').diff, -20)

  // Скорость есть только у A: разницы и победителя нет
  assert.equal(row('avgSpeedKmh').valueA, 5)
  assert.equal(row('avgSpeedKmh').valueB, null)
  assert.equal(row('avgSpeedKmh').diff, null)

  // Высота у B неизвестна — строка остаётся, но без разницы
  assert.equal(row('maxElevationM').valueB, null)
  assert.equal(row('maxElevationM').winner, null)

  // Сброса нет ни у кого — строки нет вовсе
  assert.equal(row('descentM'), undefined)
})

test('сравнение: доли скоростей выравниваются по общим корзинам', () => {
  const paceA = { available: true, speedBins: { bins: [{ key: 'ge-5', sharePct: 100 }] } }
  const result = compareSpeedBins(paceA, null)

  assert.equal(result.available, true)
  assert.equal(result.availableA, true)
  assert.equal(result.availableB, false)

  const fast = result.bins.find((bin) => bin.key === 'ge-5')
  assert.equal(fast.shareA, 100)
  assert.equal(fast.shareB, null)

  const slow = result.bins.find((bin) => bin.key === '0.5-1')
  assert.equal(slow.shareA, null)
  assert.equal(slow.shareB, null)

  assert.equal(compareSpeedBins(null, null).available, false)
})

test('сравнение: доли уклонов выравниваются по ключу, чужие корзины — null', () => {
  const analyticsA = {
    charts: {
      slopeHistogram: {
        bins: [
          { key: 'down-steep', label: 'спуск круче 30 %', tone: 'down-steep', sharePct: 5 },
          { key: 'up', label: 'подъём 10–20 %', tone: 'up', sharePct: 10 }
        ]
      }
    }
  }
  const analyticsB = {
    charts: {
      slopeHistogram: {
        bins: [{ key: 'up', label: 'подъём 10–20 %', tone: 'up', sharePct: 30 }]
      }
    }
  }

  const result = compareSlopeBins(analyticsA, analyticsB)
  assert.equal(result.available, true)
  assert.equal(result.bins.length, 2)

  const up = result.bins.find((bin) => bin.key === 'up')
  assert.equal(up.shareA, 10)
  assert.equal(up.shareB, 30)

  const down = result.bins.find((bin) => bin.key === 'down-steep')
  assert.equal(down.shareA, 5)
  assert.equal(down.shareB, null)

  assert.equal(compareSlopeBins({}, {}).available, false)
})

test('сравнение: высотные пояса строятся с общим шагом для обоих треков', () => {
  // Перепад общий 100 м → шаг ступени 20 м
  const pointsA = [
    { distanceM: 0, smoothEle: 110 },
    { distanceM: 500, smoothEle: 130 },
    { distanceM: 1000, smoothEle: 150 }
  ]
  const pointsB = [
    { distanceM: 0, smoothEle: 210 },
    { distanceM: 1000, smoothEle: 210 }
  ]

  const result = compareElevationBands(pointsA, pointsB)
  assert.equal(result.available, true)
  assert.equal(result.stepM, 20)

  const byKey = (key) => result.bins.find((bin) => bin.key === key)
  assert.equal(byKey('120-140').shareA, 50)
  assert.equal(byKey('120-140').shareB, 0)
  assert.equal(byKey('140-160').shareA, 50)
  assert.equal(byKey('200-220').shareB, 100)
  assert.equal(byKey('200-220').shareA, 0)

  // Пояса идут сверху вниз
  assert.ok(result.bins[0].lowM > result.bins[result.bins.length - 1].lowM)

  // Без высоты в обоих треках поясов нет
  assert.equal(compareElevationBands([], []).available, false)
})

test('сравнение: ссылка на трек из поля ввода и адрес страницы', () => {
  assert.equal(trackRefFromInput('https://trekaem.ru/track/altai-2024?x=1'), 'altai-2024')
  assert.equal(trackRefFromInput('/track/altai-2024'), 'altai-2024')
  assert.equal(trackRefFromInput('/track/%D0%B0%D0%BB%D1%82%D0%B0%D0%B9'), 'алтай')
  assert.equal(trackRefFromInput('  altai-2024  '), 'altai-2024')
  assert.equal(trackRefFromInput('/compare?a=one&b=two'), 'one')
  assert.equal(trackRefFromInput(''), '')
  assert.equal(trackRefFromInput('   '), '')

  assert.equal(buildComparePath('one', 'two'), '/compare?a=one&b=two')
  assert.equal(buildComparePath('one'), '/compare?a=one')
  assert.equal(buildComparePath('', ''), '/compare')
})

test('темп: километры, средняя скорость и корзина скорости без пауз', () => {
  // 25 шагов по 100 м = 2,5 км; каждый шаг за 60 с → 6 км/ч
  const pace = computeTrackPace(buildGpx({ steps: 25 }))

  assert.equal(pace.available, true)
  assert.equal(pace.reason, 'ok')
  assert.equal(pace.splits.length, 3)
  assert.equal(pace.splits[0].speedKmh, 6)
  assert.equal(pace.splits[0].movingSeconds, 600)
  assert.equal(pace.splits[0].isPartial, false)
  assert.equal(pace.splits[2].isPartial, true)
  // Неполный последний километр в лучшие не попадает
  assert.deepEqual(pace.bestKms, [1, 2])
  assert.equal(pace.avgSpeedKmh, 6)

  const fastBin = pace.speedBins.bins.find((bin) => bin.key === 'ge-5')
  assert.equal(fastBin.sharePct, 100)
})

test('темп: пауза длиннее 5 минут не идёт в движение, но не сдвигает километры', () => {
  // После 5-го шага — 10 минут стоянки: интервал 14 минут отбрасывается
  const pace = computeTrackPace(buildGpx({ steps: 25, pauseAt: 5, pauseSeconds: 660 }))

  assert.equal(pace.available, true)
  // 24 участка по 60 с; средняя скорость по движению та же
  assert.equal(pace.avgSpeedKmh, 6)
  assert.equal(pace.movingKm, 2.4)
  assert.equal(pace.splits[0].speedKmh, 6)
  // Всего пройдено 2,5 км, километровых отрезков столько же
  assert.equal(pace.splits.length, 3)
})

test('темп: GPX без времени — скорости нет, причина no_time', () => {
  const pace = computeTrackPace(buildGpx({ steps: 25, withTime: false }))

  assert.equal(pace.available, false)
  assert.equal(pace.reason, 'no_time')
  assert.deepEqual(pace.splits, [])
  assert.deepEqual(pace.bestKms, [])
  assert.equal(pace.avgSpeedKmh, null)
})

