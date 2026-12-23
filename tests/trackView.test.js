// Тесты карты «все треки»: правила видимой области, LOD, цвета авторов и
// композабла загрузки (кэш, отмена устаревших ответов, мелкий масштаб).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ALL_TRACKS_MIN_ZOOM,
  authorColor,
  bboxFromLeafletBounds,
  bboxFromMaplibreBounds,
  clampBbox,
  createTrackStore,
  lodForZoom,
  padBbox,
  resolveMinZoom,
  trackColor,
  trackLabelText,
  viewRequestKey
} from '../shared/utils/trackView.js'
import {
  normalizeViewPayload,
  normalizeViewPhotos,
  useTracksInView
} from '../app/composables/useTracksInView.js'

test('LOD выбирается по масштабу карты', () => {
  assert.equal(lodForZoom(7), 'low')
  assert.equal(lodForZoom(8), 'mid')
  assert.equal(lodForZoom(11), 'mid')
  assert.equal(lodForZoom(12), 'high')
  assert.equal(lodForZoom('15'), 'high')
  assert.equal(lodForZoom(Number.NaN), 'low')
})

test('подпись трека: в обзоре всех треков после названия автор в скобках', () => {
  const track = { name: 'Хребет', ownerName: 'anna' }

  assert.equal(trackLabelText(track), 'Хребет')
  assert.equal(trackLabelText(track, { withOwner: true }), 'Хребет (anna)')
  assert.equal(trackLabelText({ name: '  ', ownerName: 'anna' }, { withOwner: true }), 'Без названия (anna)')
  assert.equal(trackLabelText({ name: 'Хребет', ownerName: '' }, { withOwner: true }), 'Хребет')
  assert.equal(trackLabelText(null, { withOwner: true }), 'Без названия')
})

test('минимальный масштаб из настроек не выходит за 0..22', () => {
  assert.equal(resolveMinZoom(undefined), ALL_TRACKS_MIN_ZOOM)
  assert.equal(resolveMinZoom('10'), 10)
  assert.equal(resolveMinZoom(-5), 0)
  assert.equal(resolveMinZoom(99), 22)
  assert.equal(resolveMinZoom('abc', 9), 9)
})

test('bbox обрезается по миру и расширяется с запасом', () => {
  assert.deepEqual(clampBbox({ minLon: -200, minLat: -100, maxLon: 200, maxLat: 100 }), {
    minLon: -180,
    minLat: -90,
    maxLon: 180,
    maxLat: 90
  })
  assert.equal(clampBbox(null), null)
  assert.equal(clampBbox({ minLon: 'x', minLat: 0, maxLon: 1, maxLat: 1 }), null)

  const padded = padBbox({ minLon: 10, minLat: 20, maxLon: 12, maxLat: 24 })

  assert.deepEqual(padded, { minLon: 9.5, minLat: 19, maxLon: 12.5, maxLat: 25 })
  assert.deepEqual(padBbox({ minLon: -180, minLat: -90, maxLon: 180, maxLat: 90 }), {
    minLon: -180,
    minLat: -90,
    maxLon: 180,
    maxLat: 90
  })
})

test('bbox из границ Leaflet и MapLibre приводится к одному виду', () => {
  assert.deepEqual(
    bboxFromLeafletBounds([
      [43, 40],
      [44, 42]
    ]),
    { minLon: 40, minLat: 43, maxLon: 42, maxLat: 44 }
  )
  assert.equal(bboxFromLeafletBounds('нет'), null)

  const maplibreBounds = {
    getWest: () => 40,
    getSouth: () => 43,
    getEast: () => 42,
    getNorth: () => 44
  }

  assert.deepEqual(bboxFromMaplibreBounds(maplibreBounds), {
    minLon: 40,
    minLat: 43,
    maxLon: 42,
    maxLat: 44
  })
  assert.equal(bboxFromMaplibreBounds(null), null)
})

test('ключ кэша округляет координаты и учитывает LOD и лимит', () => {
  const bbox = { minLon: 40.0001, minLat: 43.0002, maxLon: 42.0003, maxLat: 44.0004 }

  assert.equal(viewRequestKey(bbox, 10), 'mid|40|43|42|44|200')
  assert.equal(viewRequestKey(bbox, 12, 500), 'high|40|43|42|44|500')
  assert.equal(viewRequestKey(null, 10), '')
})

test('LRU-хранилище треков вытесняет давно не использованные записи', () => {
  const store = createTrackStore(2)

  store.setMany([{ id: 'a' }, { id: 'b' }])
  assert.equal(store.get('a').id, 'a')
  store.set({ id: 'c' })
  assert.equal(store.has('b'), false)
  assert.equal(store.has('a'), true)
  assert.equal(store.has('c'), true)
  assert.equal(store.size, 2)
  store.clear()
  assert.equal(store.size, 0)
})

test('цвет автора постоянен, у трека без владельца — нейтральный', () => {
  assert.equal(authorColor('user-1'), authorColor('user-1'))
  assert.notEqual(authorColor('user-1'), authorColor('user-2'))
  assert.match(authorColor('user-1'), /^hsl\(\d+ 68% 42%\)$/)
  assert.equal(trackColor({ ownerId: 'user-1' }), authorColor('user-1'))
  assert.equal(trackColor({}), '#2b6cb0')
})

test('ответ bbox нормализуется: линии, владелец, bbox и truncated', () => {
  const payload = {
    total: 5,
    lod: 'mid',
    limit: 3,
    tracks: [
      {
        id: 't1',
        name: 'Хребет',
        slug: 'hrebet',
        ownerId: 7,
        ownerName: 'anna',
        coords: [
          [
            [40, 43],
            [40.1, 43.1]
          ],
          [[41, 43]]
        ],
        bbox: [
          [40, 43],
          [40.1, 43.1]
        ]
      },
      { id: '', name: 'без id', coords: [[[40, 43], [41, 44]]] },
      { id: 't2', name: 'пустой', coords: [] },
      {
        id: 't3',
        name: 'Без bbox',
        ownerId: 'u3',
        lines: [[[45, 44], [45.5, 44.5]]]
      }
    ]
  }
  const result = normalizeViewPayload(payload)

  assert.equal(result.tracks.length, 2)
  assert.equal(result.lod, 'mid')
  assert.equal(result.limit, 3)
  assert.equal(result.total, 5)
  assert.equal(result.truncated, true)
  assert.deepEqual(result.tracks[0], {
    id: 't1',
    name: 'Хребет',
    slug: 'hrebet',
    ownerId: '7',
    ownerName: 'anna',
    startedAt: null,
    distanceKm: 0,
    ascentM: 0,
    movingTimeMin: null,
    kcal: null,
    kcalActive: null,
    timeEstimated: false,
    lines: [
      [
        [40, 43],
        [40.1, 43.1]
      ]
    ],
    segments: [
      [
        [40, 43],
        [40.1, 43.1]
      ]
    ],
    bbox: [
      [40, 43],
      [40.1, 43.1]
    ]
  })
  assert.deepEqual(result.tracks[1].bbox, [
    [45, 44],
    [45.5, 44.5]
  ])
})

test('вершины из bbox нормализуются и попадают в трек', () => {
  const result = normalizeViewPayload({
    tracks: [
      {
        id: 't1',
        name: 'Хребет',
        lines: [
          [
            [40, 43],
            [40.1, 43.1]
          ]
        ],
        summits: [
          { id: 's1', name: 'Гут', elevationM: 1012, distanceM: 12, lat: 43.05, lon: 40.05 },
          { name: '', lat: 43, lon: 40 }
        ]
      }
    ]
  })

  assert.deepEqual(result.tracks[0].summits, [
    { id: 's1', name: 'Гут', elevationM: 1012, distanceM: 12, lat: 43.05, lon: 40.05 }
  ])

  // старый ответ без поля вершин форму трека не меняет
  const legacy = normalizeViewPayload({
    tracks: [
      {
        id: 't2',
        name: 'Без вершин',
        lines: [
          [
            [40, 43],
            [40.1, 43.1]
          ]
        ]
      }
    ]
  })

  assert.equal('summits' in legacy.tracks[0], false)
})

test('фото из bbox нормализуются, а снимки без координат отбрасываются', () => {
  const photos = normalizeViewPhotos({
    photos: [
      {
        id: 'p1',
        lat: 43.2,
        lng: 40.5,
        trackId: 't1',
        caption: 'Вид на хребет',
        takenAt: '2026-07-01T10:00:00.000Z',
        createdAt: '2026-07-02T10:00:00.000Z',
        positionSource: 'exif',
        thumbUrl: '/api/photos/p1/thumb',
        photoUrl: '/api/photos/p1/large'
      },
      { id: 'p2', lat: null, lng: 40.5, trackId: 't1' },
      { id: '', lat: 43, lng: 40 },
      { id: 'p3', lat: '43', lng: '40', groupId: 'g1' },
      null
    ]
  })

  assert.equal(photos.length, 2)
  assert.deepEqual(photos[0], {
    id: 'p1',
    lat: 43.2,
    lng: 40.5,
    trackId: 't1',
    groupId: null,
    caption: 'Вид на хребет',
    takenAt: '2026-07-01T10:00:00.000Z',
    createdAt: '2026-07-02T10:00:00.000Z',
    positionSource: 'exif',
    thumbUrl: '/api/photos/p1/thumb',
    photoUrl: '/api/photos/p1/large'
  })
  assert.equal(photos[1].id, 'p3')
  assert.equal(photos[1].lat, 43)
  assert.equal(photos[1].groupId, 'g1')
  // Ссылки на файлы можно не присылать: они собираются по id
  assert.equal(photos[1].thumbUrl, '/api/photos/p3/thumb')
  assert.equal(photos[1].photoUrl, '/api/photos/p3/large')
})

function makeView(overrides = {}) {
  return {
    bbox: { minLon: 40, minLat: 43, maxLon: 42, maxLat: 44 },
    zoom: 10,
    ...overrides
  }
}

function abortableFetch() {
  const calls = []

  function fetchImpl(url, { signal }) {
    return new Promise((resolve, reject) => {
      const call = { url, resolve, reject, aborted: false }
      calls.push(call)
      signal.addEventListener('abort', () => {
        call.aborted = true
        const error = new Error('aborted')
        error.name = 'AbortError'
        reject(error)
      })
    })
  }

  return { calls, fetchImpl }
}

test('bbox-запрос уходит с запасом, кэшируется и отменяет устаревший ответ', async () => {
  const { calls, fetchImpl } = abortableFetch()
  const view = useTracksInView({ fetchImpl, debounceMs: 0 })

  const first = view.load(makeView())
  const second = view.load(makeView({ zoom: 12 }))

  assert.equal(calls.length, 2)
  assert.equal(calls[0].aborted, true)
  assert.match(calls[0].url, /\/api\/tracks\/bbox\?/)
  assert.match(calls[0].url, /bbox=39\.5%2C42\.75%2C42\.5%2C44\.25/)
  assert.match(calls[0].url, /zoom=10/)
  assert.match(calls[0].url, /limit=200/)

  calls[1].resolve({
    total: 1,
    lod: 'high',
    limit: 200,
    tracks: [
      { id: 't1', name: 'Трек', ownerId: 'u1', ownerName: 'anna', coords: [[[40, 43], [41, 44]]] }
    ],
    photos: [{ id: 'p1', lat: 43.5, lng: 40.5, trackId: 't1', caption: 'Снимок' }]
  })

  assert.equal(await first, null)
  assert.equal((await second).total, 1)
  assert.equal(view.tracks.value.length, 1)
  assert.equal(view.tracks.value[0].ownerName, 'anna')
  assert.equal(view.photos.value.length, 1)
  assert.equal(view.photos.value[0].trackId, 't1')
  assert.equal(view.isLoading.value, false)

  // Тот же вид и масштаб — ответ из кэша, новый запрос не нужен
  const cached = await view.load(makeView({ zoom: 12 }))

  assert.equal(calls.length, 2)
  assert.equal(cached.total, 1)
})

test('мелкий масштаб не запрашивает сервер, а ошибка показывает сообщение', async () => {
  let calls = 0
  const okPayload = { total: 0, tracks: [], photos: [{ id: 'p1', lat: 43, lng: 40 }] }
  let failNext = false
  const view = useTracksInView({
    debounceMs: 0,
    fetchImpl: async () => {
      calls += 1
      if (failNext) throw new Error('сеть недоступна')
      return okPayload
    }
  })

  await view.load(makeView({ zoom: 6 }))
  assert.equal(calls, 0)
  assert.equal(view.zoomTooLow.value, true)
  assert.deepEqual(view.tracks.value, [])
  assert.deepEqual(view.photos.value, [])

  await view.load(makeView({ zoom: 10 }))
  assert.equal(calls, 1)
  assert.equal(view.zoomTooLow.value, false)
  assert.equal(view.photos.value.length, 1)

  failNext = true
  await view.load(
    makeView({ zoom: 10, bbox: { minLon: 30, minLat: 43, maxLon: 31, maxLat: 44 } })
  )
  assert.equal(view.errorMessage.value, 'сеть недоступна')
  assert.deepEqual(view.tracks.value, [])
  assert.deepEqual(view.photos.value, [])

  failNext = false
  await view.retry()
  assert.equal(view.errorMessage.value, '')
  assert.equal(calls, 3)
})

test('deactivate отменяет запрос и очищает состояние', async () => {
  const { calls, fetchImpl } = abortableFetch()
  const view = useTracksInView({ fetchImpl, debounceMs: 0 })

  const pending = view.activate(makeView())

  assert.equal(view.isActive.value, true)
  assert.equal(calls.length, 1)
  view.deactivate()
  assert.equal(calls[0].aborted, true)
  assert.equal(await pending, null)
  assert.equal(view.isActive.value, false)
  assert.equal(view.isLoading.value, false)
  assert.deepEqual(view.tracks.value, [])
  assert.deepEqual(view.photos.value, [])
})
