import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyticsAscentMismatch,
  buildAnalytics,
  pointAtDistanceKm,
  sampleByDistance
} from '../shared/utils/trackAnalytics.js'
import { EFFORT_ASCENT_DIVISOR_M } from '../shared/utils/trackDifficulty.js'
import { assessTrackDifficulty } from '../server/utils/trackDifficulty.js'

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

// Те же точки в виде сегментов [lon, lat, ele], как их отдаёт API карте
function toSegment(points) {
  return points.map((point) => [point.lon, point.lat, point.ele])
}

// Ровный уклон pct процентов на шаге stepM
function slopeEle(pct, { base = 1000, stepM = 10 } = {}) {
  return (i) => base + i * stepM * (pct / 100)
}

function binByKey(bins, key) {
  return bins.find((bin) => bin.key === key)
}

test('аналитика: пустой вход и трек без высоты не строятся', () => {
  assert.equal(buildAnalytics([]).available, false)
  assert.equal(buildAnalytics([]).reason, 'no_points')
  assert.equal(buildAnalytics(null).reason, 'no_points')
  // Одна точка — это ещё не трек
  assert.equal(buildAnalytics([[{ lat: 43, lon: 42, ele: 1000 }]]).reason, 'no_points')

  const noEle = buildAnalytics([linePoints({ steps: 50, eleOf: () => null })])
  assert.equal(noEle.available, false)
  assert.equal(noEle.reason, 'no_elevation')

  const zeros = buildAnalytics([linePoints({ steps: 50, eleOf: () => 0 })])
  assert.equal(zeros.reason, 'no_elevation')

  const nan = buildAnalytics([linePoints({ steps: 50, eleOf: () => Number.NaN })])
  assert.equal(nan.reason, 'no_elevation')
})

test('аналитика: плоский трек 2 км без набора и спуска', () => {
  const flat = buildAnalytics([toSegment(linePoints({ steps: 200, eleOf: () => 1000 }))])

  assert.equal(flat.available, true)
  assert.ok(Math.abs(flat.stats.distanceKm - 2) < 0.01)
  assert.equal(flat.stats.ascentM, 0)
  assert.equal(flat.stats.descentM, 0)
  assert.equal(flat.stats.elevationRangeM, 0)
  assert.equal(flat.stats.maxSlopePct, 0)
  assert.equal(flat.stats.steepSharePct, 0)
  assert.equal(flat.stats.steepShare35Pct, 0)
  assert.equal(flat.stats.steepDescentSharePct, 0)

  // Графиков «Крутизна по дистанции» и «Коридор высоты» больше нет: уклон
  // считается только для итоговых чисел и гистограммы
  assert.equal(flat.charts.slope, undefined)
  assert.equal(flat.charts.heightCorridor, undefined)

  // Ноль процентов попадает в корзину «подъём до 10 %»
  const bins = flat.charts.slopeHistogram.bins
  assert.equal(bins.length, 8)
  assert.equal(binByKey(bins, 'up-gentle').sharePct, 100)

  // Плоский трек — одна высотная полоса на всю длину
  const bands = flat.charts.altitudeBands.bands
  assert.equal(bands.length, 1)
  assert.equal(bands[0].sharePct, 100)
  assert.equal(bands[0].isPeak, true)

  // Два километра — два столбца, усилие равно длине
  assert.equal(flat.charts.climbByKm.bins.length, 2)
  assert.equal(flat.charts.effortByKm.bins.length, 2)
  for (const bin of flat.charts.effortByKm.bins) {
    assert.ok(Math.abs(bin.effortKm - 1) < 0.05, `усилие ${bin.effortKm}`)
  }
})

test('аналитика: ровный подъём 3 км и 300 м', () => {
  const analytics = buildAnalytics([linePoints({ steps: 300, eleOf: slopeEle(10) })])

  assert.equal(analytics.available, true)
  assert.ok(Math.abs(analytics.stats.distanceKm - 3) < 0.05)
  assert.ok(Math.abs(analytics.stats.ascentM - 300) <= 5)
  assert.equal(analytics.stats.descentM, 0)
  assert.ok(Math.abs(analytics.stats.avgSlopePct - 10) < 0.5)
  assert.ok(Math.abs(analytics.stats.maxSlopePct - 10) < 0.5)
  assert.equal(analytics.stats.steepSharePct, 0)

  const bins = analytics.charts.slopeHistogram.bins
  // Ровно 10 % стоит на границе корзин: из-за округления гаверсинусов шаг может
  // уйти в «до 10 %» или в «10–20 %», но не дальше
  const around10 = binByKey(bins, 'up-gentle').sharePct + binByKey(bins, 'up').sharePct
  assert.ok(around10 > 95, `около 10 %: ${around10}`)

  // Набор по километрам складывается в общий набор
  const climbBins = analytics.charts.climbByKm.bins
  assert.equal(climbBins.length, 3)
  const climbSum = climbBins.reduce((sum, bin) => sum + bin.ascentM, 0)
  assert.ok(Math.abs(climbSum - analytics.stats.ascentM) <= 1.5)

  // Усилия: длина плюс набор / 100 (итог округлён до десятых)
  const expectedEffort = analytics.totalKm + analytics.stats.ascentM / EFFORT_ASCENT_DIVISOR_M
  assert.ok(Math.abs(analytics.stats.effortKm - expectedEffort) < 0.06)
  const effortSum = analytics.charts.effortByKm.bins.reduce((sum, bin) => sum + bin.effortKm, 0)
  assert.ok(Math.abs(effortSum - analytics.stats.effortKm) <= 0.3)
})

test('аналитика: крутой подъём 25 % попадает в крутые, но не в очень крутые', () => {
  const analytics = buildAnalytics([linePoints({ steps: 100, eleOf: slopeEle(25) })])

  assert.ok(analytics.stats.steepSharePct > 90, `доля > 20 %: ${analytics.stats.steepSharePct}`)
  assert.equal(analytics.stats.steepShare35Pct, 0)
  assert.ok(analytics.stats.maxSlopePct > 20 && analytics.stats.maxSlopePct < 30)

  const bins = analytics.charts.slopeHistogram.bins
  assert.ok(binByKey(bins, 'up-steep').sharePct > 90)
  assert.equal(binByKey(bins, 'up-very-steep').sharePct, 0)
})

test('аналитика: подъём 40 % — очень крутой', () => {
  const analytics = buildAnalytics([linePoints({ steps: 100, eleOf: slopeEle(40) })])

  assert.ok(analytics.stats.steepSharePct > 90)
  assert.ok(analytics.stats.steepShare35Pct > 90)
  assert.ok(binByKey(analytics.charts.slopeHistogram.bins, 'up-very-steep').sharePct > 90)
})

test('аналитика: крутой спуск 35 % учитывается отдельно', () => {
  const analytics = buildAnalytics([
    linePoints({ steps: 100, eleOf: slopeEle(-35, { base: 1500 }) })
  ])

  assert.ok(Math.abs(analytics.stats.descentM - 350) <= 10)
  assert.equal(analytics.stats.ascentM, 0)
  assert.ok(analytics.stats.steepDescentSharePct > 90)
  assert.ok(binByKey(analytics.charts.slopeHistogram.bins, 'down-steep').sharePct > 90)
})

test('аналитика: «пила» вверх-вниз даёт набор и спуск без удвоения', () => {
  const half = 25
  // 4 полных цикла: 25 шагов вверх по 2,5 м, затем 25 шагов вниз
  const eleOf = (i) => {
    const within = i % (2 * half)
    const up = Math.min(within, 2 * half - within)

    return 1000 + up * 2.5
  }
  const analytics = buildAnalytics([linePoints({ steps: 8 * half, eleOf })])

  // Четыре подъёма и четыре спуска по ~62,5 м
  assert.ok(analytics.stats.ascentM > 200 && analytics.stats.ascentM <= 270, `набор ${analytics.stats.ascentM}`)
  assert.ok(analytics.stats.descentM > 200 && analytics.stats.descentM <= 270)
  assert.ok(analytics.stats.elevationRangeM > 40 && analytics.stats.elevationRangeM <= 70)

  const climbSum = analytics.charts.climbByKm.bins.reduce((sum, bin) => sum + bin.ascentM, 0)
  assert.ok(Math.abs(climbSum - analytics.stats.ascentM) <= 2)

  const downSum = analytics.charts.climbByKm.bins.reduce((sum, bin) => sum + bin.descentM, 0)
  assert.ok(Math.abs(downSum - analytics.stats.descentM) <= 2)
})

// Смешанный трек: 1 км подъём 10 %, 1 км 30 %, 1 км спуск 25 %
function mixedPoints({ decimate = 1 } = {}) {
  const eleOf = (i) => {
    if (i <= 100) return 1000 + i
    if (i <= 200) return 1100 + (i - 100) * 3

    return 1400 - (i - 200) * 2.5
  }
  const points = linePoints({ steps: 300, eleOf })
  if (decimate <= 1) return points

  const picked = points.filter((_, index) => index % decimate === 0)
  const last = points[points.length - 1]
  if (picked[picked.length - 1] !== last) picked.push(last)

  return picked
}

test('аналитика: итоги совпадают с серверной оценкой сложности', () => {
  const points = mixedPoints()
  const server = assessTrackDifficulty(points)
  const analytics = buildAnalytics([points])

  assert.equal(server.status, 'ok')
  assert.equal(analytics.stats.distanceKm, server.distanceKm)
  assert.equal(analytics.stats.ascentM, server.ascentM)
  assert.equal(analytics.stats.descentM, server.descentM)
  assert.equal(analytics.stats.maxElevationM, server.maxElevationM)
  assert.equal(analytics.stats.minElevationM, server.minElevationM)
  assert.equal(analytics.stats.elevationRangeM, server.elevationRangeM)
  assert.equal(analytics.stats.avgSlopePct, server.avgSlopePct)
  assert.equal(analytics.stats.maxSlopePct, server.maxSlopePct)
  assert.equal(analytics.stats.steepSharePct, server.steepSharePct)
  assert.equal(analytics.stats.steepShare35Pct, server.steepShare35Pct)
  assert.equal(analytics.stats.steepDescentSharePct, server.steepDescentSharePct)
  assert.ok(Math.abs(analytics.stats.effortKm - server.breakdown.effortKm) <= 0.02)
  assert.ok(analytics.stats.steepSharePct > 0)
})

test('аналитика: выброс высоты на 100 м не попадает в максимум и уклон', () => {
  const points = linePoints({
    steps: 200,
    eleOf: (i) => 1000 + i * 0.5 + (i === 100 ? 100 : 0)
  })
  const server = assessTrackDifficulty(points)
  const analytics = buildAnalytics([points])

  assert.equal(analytics.stats.maxElevationM, server.maxElevationM)
  assert.ok(analytics.stats.maxElevationM < 1110, `максимум ${analytics.stats.maxElevationM}`)
  assert.ok(analytics.stats.steepSharePct < 5, `доля крутых ${analytics.stats.steepSharePct}`)
})

test('аналитика: два сегмента считаются по отдельности, разрыв в путь не входит', () => {
  const first = linePoints({ steps: 100, eleOf: slopeEle(10) })
  const second = linePoints({ steps: 100, eleOf: (i) => 1200 + i }).map((point) => ({
    ...point,
    lat: point.lat + 0.05
  }))
  const analytics = buildAnalytics([first, second])

  // Разрыв между сегментами в длину не входит: только 1 км + 1 км
  assert.ok(Math.abs(analytics.stats.distanceKm - 2) < 0.05)
  assert.ok(Math.abs(analytics.stats.ascentM - 200) <= 10)
  // Уклон посчитан в каждом сегменте: через разрыв его не соединяют
  assert.ok(Math.abs(analytics.stats.evaluatedKm - 2) < 0.05)
  assert.ok(analytics.stats.maxSlopePct < 12, `максимум ${analytics.stats.maxSlopePct}`)
})

test('аналитика: прореживание шагом 5 меняет числа в пределах допуска', () => {
  const full = buildAnalytics([mixedPoints()])
  const thinned = buildAnalytics([mixedPoints({ decimate: 5 })])

  const ascentDiff = Math.abs(thinned.stats.ascentM - full.stats.ascentM)
  assert.ok(
    ascentDiff <= Math.max(15, full.stats.ascentM * 0.05),
    `набор ${thinned.stats.ascentM} против ${full.stats.ascentM}`
  )
  const steepDiff = Math.abs(thinned.stats.steepSharePct - full.stats.steepSharePct)
  assert.ok(
    steepDiff <= 8,
    `доля крутых ${thinned.stats.steepSharePct} против ${full.stats.steepSharePct}`
  )
  // Корзины по километрам на месте
  assert.equal(thinned.charts.climbByKm.bins.length, 3)
})

test('аналитика: трек меньше километра — один столбец', () => {
  const analytics = buildAnalytics([linePoints({ steps: 50, eleOf: slopeEle(10) })])

  assert.equal(analytics.charts.climbByKm.bins.length, 1)
  assert.equal(analytics.charts.effortByKm.bins.length, 1)
  assert.equal(analytics.charts.effortByKm.mean, analytics.charts.effortByKm.bins[0].effortKm)
})

test('аналитика: ровно 1 км — один столбец без пустого хвоста', () => {
  const analytics = buildAnalytics([linePoints({ steps: 100, eleOf: () => 1000 })])

  assert.equal(analytics.charts.climbByKm.bins.length, 1)
  assert.equal(analytics.charts.climbByKm.bins[0].rangeLabel, '0 км')
  assert.equal(analytics.charts.climbByKm.bins[0].endKm, 1)
})

test('аналитика: длинный трек объединяет километры в группы', () => {
  const points = linePoints({ steps: 1200, eleOf: slopeEle(5) })
  const analytics = buildAnalytics([points], { maxKmBins: 4 })
  const bins = analytics.charts.climbByKm.bins

  assert.equal(analytics.charts.climbByKm.binSizeKm, 3)
  assert.equal(bins.length, 4)
  assert.equal(bins[0].label, '0–3')
  assert.equal(bins[3].label, '9–12')
  assert.equal(bins[0].rangeLabel, '0–3 км')

  const effortSum = analytics.charts.effortByKm.bins.reduce((sum, bin) => sum + bin.effortKm, 0)
  assert.ok(Math.abs(effortSum - analytics.stats.effortKm) <= 0.5)
})

test('аналитика: высотные пояса идут сверху вниз и складываются в 100 %', () => {
  const analytics = buildAnalytics([linePoints({ steps: 1000, eleOf: (i) => 1000 + i * 0.5 })])
  const { bands, stepM } = analytics.charts.altitudeBands

  assert.equal(stepM, 100)
  assert.ok(bands.length >= 4)
  assert.ok(bands[0].lowM > bands[bands.length - 1].lowM)
  assert.equal(bands.filter((band) => band.isPeak).length, 1)

  const shareSum = bands.reduce((sum, band) => sum + band.sharePct, 0)
  assert.ok(Math.abs(shareSum - 100) <= 1.5, `сумма долей ${shareSum}`)
  assert.ok(bands[bands.length - 1].lowM <= analytics.stats.minElevationM)
})

test('аналитика: ближайшая точка по дистанции для маркера на карте', () => {
  const analytics = buildAnalytics([linePoints({ steps: 100, eleOf: slopeEle(10) })])
  const point = pointAtDistanceKm(analytics.points, 0.5)

  assert.ok(point)
  assert.ok(Math.abs(point.distanceKm - 0.5) < 0.02)
  assert.ok(point.lat > 43)
  assert.equal(pointAtDistanceKm([], 1), null)
  assert.equal(pointAtDistanceKm(analytics.points, Number.NaN), null)
})

test('аналитика: подпись о расхождении с карточкой только при заметной разнице', () => {
  assert.equal(analyticsAscentMismatch({ ascentM: 300 }, { ascentM: 300 }), false)
  assert.equal(analyticsAscentMismatch({ ascentM: 305 }, { ascentM: 300 }), false)
  assert.equal(analyticsAscentMismatch({ ascentM: 400 }, { ascentM: 300 }), true)
  assert.equal(analyticsAscentMismatch({ ascentM: 0 }, { ascentM: 0 }), false)
  assert.equal(analyticsAscentMismatch(null, { ascentM: 300 }), false)
})

test('аналитика: прореживание по дистанции оставляет первую и последнюю точки', () => {
  const series = Array.from({ length: 1000 }, (_, index) => ({ distanceKm: index * 0.01 }))
  const sampled = sampleByDistance(series, 50)

  assert.ok(sampled.length <= 50)
  assert.equal(sampled[0], series[0])
  assert.equal(sampled[sampled.length - 1], series[series.length - 1])
})

test('аналитика: битые координаты пропускаются, трек не ломается', () => {
  const points = linePoints({ steps: 100, eleOf: slopeEle(10) })
  const expected = buildAnalytics([linePoints({ steps: 100, eleOf: slopeEle(10) })])

  points.splice(
    50,
    0,
    { lat: Number.NaN, lon: 42, ele: 5000 },
    { lat: 43, lon: null, ele: 5000 }
  )

  const analytics = buildAnalytics([points])
  assert.equal(analytics.available, true)
  assert.equal(analytics.stats.ascentM, expected.stats.ascentM)
  assert.equal(analytics.stats.maxElevationM, expected.stats.maxElevationM)
})
