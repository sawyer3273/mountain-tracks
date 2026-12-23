import test from 'node:test'
import assert from 'node:assert/strict'

import {
  SUMMIT_FALLBACK_RADIUS_M,
  SUMMIT_MAX_COUNT,
  SUMMIT_MIN_ELEVATION_M,
  SUMMIT_NEAR_RADIUS_M,
  normalizeSummits,
  parseElevationM,
  pickTrackSummits,
  pickTrackSummitsWithFallback,
  summitDistanceToTrackM,
  summitLatLngPoints,
  summitLonLatPoints
} from '../shared/utils/summits.js'
import { cellsForSegments, parseOverpassPeaks } from '../server/utils/summitOsm.js'

const BASE = [37.5, 43.0]
// Сдвиг на север на meters метров: 1 градус широты — 111 320 м (как в restPoints)
const north = (meters) => meters / 111320
// Трек на восток по широте 43°: расстояние по долготе сжимается на cos(широты)
const lonScale = Math.cos((BASE[1] * Math.PI) / 180)
const east = (meters) => meters / (111320 * lonScale)
// Линия трека длиной 800 м на восток от BASE
const TRACK = [
  [
    [BASE[0], BASE[1]],
    [BASE[0] + 0.01, BASE[1]]
  ]
]

test('высота из ele: число, единицы, пробелы и запятая', () => {
  assert.equal(parseElevationM('2867'), 2867)
  assert.equal(parseElevationM('2867 m'), 2867)
  assert.equal(parseElevationM(' 2 867,5 '), 2867.5)
  assert.equal(parseElevationM('2143.2'), 2143.2)
  assert.equal(parseElevationM('-12'), -12)
  // числа нет — вершину не берём: порог по высоте проверить нечем
  assert.equal(parseElevationM(''), null)
  assert.equal(parseElevationM('высоко'), null)
  assert.equal(parseElevationM(null), null)
  assert.equal(parseElevationM(undefined), null)
})

test('расстояние от вершины до линии трека: перпендикуляр, конец и сегменты', () => {
  const line = [[BASE[0] - east(500), BASE[1]], [BASE[0] + east(500), BASE[1]]]

  // Вершина в 200 м севернее середины отрезка
  const middle = summitDistanceToTrackM(BASE[1] + north(200), BASE[0], [line])
  assert.ok(Math.abs(middle - 200) < 1, `ожидали 200 м, получили ${middle}`)

  // Вершина за концом трека: расстояние до последней точки, а не до продолжения
  const beyond = summitDistanceToTrackM(BASE[1], BASE[0] + east(900), [line])
  assert.ok(Math.abs(beyond - 400) < 1, `ожидали 400 м, получили ${beyond}`)

  // Из двух сегментов берётся ближайший
  const far = [[BASE[0] - east(2000), BASE[1]], [BASE[0] - east(1500), BASE[1]]]
  const nearest = summitDistanceToTrackM(BASE[1] + north(100), BASE[0], [far, line])
  assert.ok(Math.abs(nearest - 100) < 1, `ожидали 100 м, получили ${nearest}`)

  // Пустой трек и битые координаты — бесконечность
  assert.equal(summitDistanceToTrackM(BASE[1], BASE[0], []), Infinity)
  assert.equal(summitDistanceToTrackM(BASE[1], BASE[0], [[[Number.NaN, BASE[1]]]]), Infinity)
  assert.equal(summitDistanceToTrackM(Number.NaN, BASE[0], [line]), Infinity)
})

test('отбор вершин: выше 750 м, с названием, не дальше 1 км и без дублей', () => {
  const peaks = [
    { key: 'node/1', name: 'Эльбрус', elevationM: 5642, lat: BASE[1] + north(50), lon: BASE[0] + east(100) },
    // ровно 750 м — ещё не вершина по правилу
    { key: 'node/2', name: 'Сопка', elevationM: 750, lat: BASE[1] + north(40), lon: BASE[0] + east(120) },
    { key: 'node/3', name: 'Пик 751', elevationM: 751, lat: BASE[1] + north(120), lon: BASE[0] + east(200) },
    // та же гора пришла ещё раз (например, линией OSM)
    { key: 'way/4', name: 'пик 751', elevationM: 751, lat: BASE[1] + north(130), lon: BASE[0] + east(210) },
    // без названия и без высоты — пропускаем
    { key: 'node/5', name: '   ', elevationM: 3000, lat: BASE[1] + north(60), lon: BASE[0] + east(150) },
    { key: 'node/6', name: 'Без высоты', elevationM: null, lat: BASE[1] + north(60), lon: BASE[0] + east(160) },
    // дальше радиуса — пропускаем
    { key: 'node/7', name: 'Далеко', elevationM: 3000, lat: BASE[1] + north(1200), lon: BASE[0] + east(300) }
  ]

  const picked = pickTrackSummits(peaks, TRACK)

  assert.deepEqual(
    picked.map((summit) => summit.name),
    ['Эльбрус', 'Пик 751']
  )
  assert.ok(Math.abs(picked[0].distanceM - 50) <= 1)
  assert.ok(Math.abs(picked[1].distanceM - 120) <= 1)
  assert.equal(picked[0].elevationM, 5642)
})

test('отбор вершин: не больше восьми на трек, ближайшие первыми', () => {
  const peaks = Array.from({ length: 12 }, (_, index) => ({
    name: `Вершина ${index + 1}`,
    elevationM: 2000 + index,
    lat: BASE[1] + north(10 + index * 20),
    lon: BASE[0] + east(20 + index * 20)
  }))

  const picked = pickTrackSummits(peaks, TRACK)

  assert.equal(picked.length, SUMMIT_MAX_COUNT)
  assert.equal(picked[0].name, 'Вершина 1')
  for (let i = 1; i < picked.length; i += 1) {
    assert.ok(picked[i].distanceM >= picked[i - 1].distanceM)
  }
})

test('отбор вершин: радиус и порог переопределяются, дефолты — километр и 750 м', () => {
  const segments = TRACK
  const peak = {
    name: 'Гора',
    elevationM: 1000,
    lat: BASE[1] + north(1200),
    lon: BASE[0] + east(100)
  }
  const near = {
    name: 'Ближняя',
    elevationM: 1000,
    lat: BASE[1] + north(900),
    lon: BASE[0] + east(100)
  }
  const low = {
    name: 'Сопка',
    elevationM: 750,
    lat: BASE[1] + north(100),
    lon: BASE[0] + east(100)
  }

  assert.deepEqual(pickTrackSummits([peak], segments), [])
  const wider = pickTrackSummits([peak], segments, { radiusM: 1300 })
  assert.equal(wider.length, 1)
  assert.ok(wider[0].distanceM >= 1199 && wider[0].distanceM <= 1201)

  // 900 м от линии — уже в километровом радиусе по умолчанию
  assert.equal(pickTrackSummits([near], segments).length, 1)

  assert.deepEqual(pickTrackSummits([low], segments), [])
  assert.equal(pickTrackSummits([low], segments, { minElevationM: 700 }).length, 1)

  assert.equal(SUMMIT_MIN_ELEVATION_M, 750)
  assert.equal(SUMMIT_NEAR_RADIUS_M, 1000)
  assert.equal(SUMMIT_FALLBACK_RADIUS_M, 3000)
})

test('если в километре вершин нет, берутся ближайшие в трёх километрах', () => {
  const far = {
    name: 'Дальняя',
    elevationM: 3000,
    lat: BASE[1] + north(1900),
    lon: BASE[0] + east(100)
  }
  const tooFar = {
    name: 'Совсем дальняя',
    elevationM: 3200,
    lat: BASE[1] + north(3500),
    lon: BASE[0] + east(100)
  }

  // в километровый радиус она не попадает, а в блок с запасным — да
  assert.deepEqual(pickTrackSummits([far], TRACK), [])
  const picked = pickTrackSummitsWithFallback([far, tooFar], TRACK)
  assert.deepEqual(
    picked.map((summit) => summit.name),
    ['Дальняя']
  )
  assert.ok(picked[0].distanceM >= 1899 && picked[0].distanceM <= 1901)

  // есть вершина в километре — до дальних дело не доходит
  const near = {
    name: 'Ближняя',
    elevationM: 2500,
    lat: BASE[1] + north(300),
    lon: BASE[0] + east(100)
  }
  assert.deepEqual(
    pickTrackSummitsWithFallback([far, near], TRACK).map((summit) => summit.name),
    ['Ближняя']
  )
})

test('разбор ответа Overpass: вершины с названием и высотой, остальное мимо', () => {
  const peaks = parseOverpassPeaks({
    elements: [
      {
        type: 'node',
        id: 1,
        lat: 43.1,
        lon: 37.6,
        tags: { natural: 'peak', name: 'Казбек', ele: '5033' }
      },
      // линия с центром: координаты берутся из center
      {
        type: 'way',
        id: 2,
        center: { lat: 43.2, lon: 37.7 },
        tags: { natural: 'peak', name: 'Крестовая', ele: '2 100 m' }
      },
      // два имени через «/» в name: берём русское name:ru
      {
        type: 'node',
        id: 6,
        lat: 43.4,
        lon: 37.9,
        tags: {
          natural: 'peak',
          name: 'Джантуган / ჯანთუგანი',
          'name:ru': 'Джантуган',
          ele: '4012'
        }
      },
      // пустой name:ru не мешает: остаётся общее name
      {
        type: 'node',
        id: 7,
        lat: 43.5,
        lon: 38.0,
        tags: { natural: 'peak', name: 'Узловая', 'name:ru': '  ', ele: '3872' }
      },
      // без названия — пропускаем
      { type: 'node', id: 3, lat: 43.3, lon: 37.8, tags: { natural: 'peak', ele: '3000' } },
      // без высоты — пропускаем
      { type: 'node', id: 4, lat: 43.3, lon: 37.8, tags: { natural: 'peak', name: 'Без высоты' } },
      // перевал — не вершина
      {
        type: 'node',
        id: 5,
        lat: 43.3,
        lon: 37.8,
        tags: { natural: 'saddle', name: 'Перевал', ele: '2500' }
      }
    ]
  })

  assert.equal(peaks.length, 4)
  assert.deepEqual(peaks[0], {
    key: 'node/1',
    name: 'Казбек',
    elevationM: 5033,
    lat: 43.1,
    lon: 37.6
  })
  assert.equal(peaks[1].key, 'way/2')
  assert.equal(peaks[1].elevationM, 2100)
  assert.equal(peaks[1].lat, 43.2)
  assert.equal(peaks[1].lon, 37.7)
  assert.equal(peaks[2].name, 'Джантуган')
  assert.equal(peaks[2].elevationM, 4012)
  assert.equal(peaks[3].name, 'Узловая')

  // мусор вместо ответа не роняет разбор
  assert.deepEqual(parseOverpassPeaks(null), [])
  assert.deepEqual(parseOverpassPeaks({ elements: 'нет' }), [])
})

test('список вершин с сервера нормализуется, а битые записи отбрасываются', () => {
  const list = normalizeSummits([
    {
      id: 's1',
      name: '  Гут ',
      elevationM: '1012',
      distanceM: '12',
      lat: '43.5',
      lon: '40.1'
    },
    { name: 'Без координат', lat: null, lon: 40 },
    { name: '', lat: 43, lon: 40 },
    null,
    { name: 'Без высоты', lat: 43.1, lon: 40.2 }
  ])

  assert.equal(list.length, 2)
  assert.deepEqual(list[0], {
    id: 's1',
    name: 'Гут',
    elevationM: 1012,
    distanceM: 12,
    lat: 43.5,
    lon: 40.1
  })
  assert.equal(list[1].elevationM, null)
  assert.equal(list[1].distanceM, null)

  // мусор вместо списка не роняет разбор
  assert.deepEqual(normalizeSummits(null), [])
  assert.deepEqual(normalizeSummits('нет'), [])
})

test('квадраты Overpass: соседние точки — один квадрат, длинный трек — несколько', () => {
  // 43 / 0,5 = 86, 37,5 / 0,5 = 75 — квадрат 86:75
  const same = cellsForSegments([
    [
      [37.5, 43.0],
      [37.6, 43.1]
    ]
  ])
  assert.deepEqual(same, [{ key: '86:75', latIndex: 86, lonIndex: 75 }])

  const far = cellsForSegments([
    [
      [37.5, 43.0],
      [38.5, 43.0],
      [38.5, 44.5]
    ]
  ])
  assert.equal(far.length, 3)

  // битые координаты пропускаем
  assert.deepEqual(cellsForSegments([[[200, 43.0]]]), [])
  assert.deepEqual(cellsForSegments([]), [])
})

test('точки вершин для охвата карты: порядок осей Leaflet и MapLibre, битые записи пропускаются', () => {
  const summits = [
    { name: 'Асбестная', lat: 44.0087537, lon: 40.4552 },
    { name: 'Без широты', lat: null, lon: 40.1 },
    { name: 'Пустая долгота', lat: 44, lon: '' },
    { name: 'Строкой', lat: '43.5', lon: '40.2' },
    null,
    'нет'
  ]

  // Leaflet ждёт [lat, lon], MapLibre — [lon, lat]; null и пустая строка не ноль
  assert.deepEqual(summitLatLngPoints(summits), [
    [44.0087537, 40.4552],
    [43.5, 40.2]
  ])
  assert.deepEqual(summitLonLatPoints(summits), [
    [40.4552, 44.0087537],
    [40.2, 43.5]
  ])

  assert.deepEqual(summitLatLngPoints(null), [])
  assert.deepEqual(summitLonLatPoints('нет'), [])
})
