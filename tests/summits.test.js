import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  detectSummits,
  fallbackSummitName,
  summitPointAtDistance
} from '../shared/utils/summits.js'
import { parseOverpassElements, pickOsmName } from '../server/utils/summitOsm.js'

const BASE_LON = 35.2
const BASE_LAT = 44.9
const M_PER_DEG_LAT = 111194.93
const M_PER_DEG_LON = M_PER_DEG_LAT * Math.cos((BASE_LAT * Math.PI) / 180)

// Высоты профиля с равным шагом по долготе: точки идут на восток
function elevations(parts, stepM = 20, startLon = BASE_LON) {
  return parts.map((ele, index) => [
    startLon + (index * stepM) / M_PER_DEG_LON,
    BASE_LAT,
    ele
  ])
}

// Линейный подъём или спуск от from до to включительно
function line(from, to, count) {
  return Array.from(
    { length: count },
    (_, index) => from + ((to - from) * index) / (count - 1)
  )
}

// Одна вершина: подъём 1000 → 1300 и спуск до 950
const PEAK_ELEVATIONS = [
  ...line(1000, 1300, 31),
  ...line(1300, 950, 36).slice(1)
]
// Две вершины с перевалом между ними: 1000 → 1300 → 1050 → 1250 → 1000
const TWO_PEAKS_ELEVATIONS = [
  ...line(1000, 1300, 31),
  ...line(1300, 1050, 26).slice(1),
  ...line(1050, 1250, 21).slice(1),
  ...line(1250, 1000, 26).slice(1)
]

test('вершины: одна вершина с подъёмом больше порога найдена', () => {
  const { available, items } = detectSummits([elevations(PEAK_ELEVATIONS)])

  assert.equal(available, true)
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'peak')
  assert.match(items[0].name, /^Вершина /)
  assert.ok(items[0].elevationM > 1250)
  assert.ok(items[0].prominenceM >= 100)
  assert.ok(items[0].distanceM > 0)
  assert.ok(Number.isFinite(items[0].lat) && Number.isFinite(items[0].lon))
})

test('вершины: между двумя вершинами появляется перевал', () => {
  const { items } = detectSummits([elevations(TWO_PEAKS_ELEVATIONS)])
  const kinds = items.map((item) => item.kind)

  assert.deepEqual(kinds, ['peak', 'pass', 'peak'])

  const pass = items[1]
  assert.match(pass.name, /^Перевал /)
  assert.ok(pass.elevationM < items[0].elevationM)
  assert.ok(pass.elevationM < items[2].elevationM)
  assert.ok(pass.distanceM > items[0].distanceM)
  assert.ok(pass.distanceM < items[2].distanceM)
})

test('вершины: бугор ниже порога выдающегося подъёма не считается вершиной', () => {
  const bump = [...line(1000, 1050, 11), ...line(1050, 1020, 6).slice(1)]
  const { available, items } = detectSummits([elevations(bump)])

  assert.equal(available, true)
  assert.deepEqual(items, [])
})

test('вершины: близкие кандидаты склеиваются в одну гору по большей значимости', () => {
  // Вторая вершина выше первой, но между ними всего около 300 м
  const close = [
    ...line(1000, 1400, 21),
    ...line(1400, 1150, 6).slice(1),
    ...line(1150, 1350, 6).slice(1),
    ...line(1350, 900, 10).slice(1)
  ]
  const { items } = detectSummits([elevations(close, 10)])
  const peaks = items.filter((item) => item.kind === 'peak')

  assert.equal(peaks.length, 1)
  assert.ok(peaks[0].elevationM > 1300)
  assert.equal(items.some((item) => item.kind === 'pass'), false)
})

test('вершины: сегменты трека считаются отдельно, перевала через разрыв нет', () => {
  const first = elevations(PEAK_ELEVATIONS, 20, BASE_LON)
  const second = elevations(PEAK_ELEVATIONS, 20, BASE_LON + 0.2)
  const { items } = detectSummits([first, second])

  assert.equal(items.filter((item) => item.kind === 'peak').length, 2)
  assert.equal(items.some((item) => item.kind === 'pass'), false)
})

test('вершины: без высот профиль не строится', () => {
  const empty = detectSummits([])
  const noElevation = detectSummits([
    elevations([100, 200, 300]).map(([lon, lat]) => [lon, lat, null])
  ])

  assert.equal(empty.available, false)
  assert.deepEqual(empty.items, [])
  assert.equal(noElevation.available, false)
})

test('вершины: запасные имена с пробелом между разрядами', () => {
  assert.equal(fallbackSummitName('peak', 2143), 'Вершина 2 143 м')
  assert.equal(fallbackSummitName('pass', 1920), 'Перевал 1 920 м')
  assert.equal(fallbackSummitName('peak', null), 'Вершина')
})

test('вершины: точка метки берётся по расстоянию от старта', () => {
  const segments = [elevations(PEAK_ELEVATIONS)]
  const start = summitPointAtDistance(segments, 0)
  const far = summitPointAtDistance(segments, 999999)
  const middle = summitPointAtDistance(segments, 600)

  // Старт трека: сглаженная высота близка к первой точке, координаты её же
  assert.ok(start.elevationM >= 1000 && start.elevationM <= 1030)
  assert.equal(start.lat, BASE_LAT)
  assert.equal(start.lon, segments[0][0][0])
  assert.ok(far.distanceM > 1000)
  assert.ok(middle.distanceM >= 550 && middle.distanceM <= 650)
  assert.equal(summitPointAtDistance(segments, -1), null)
  assert.equal(summitPointAtDistance(segments, 'abc'), null)
})

test('OSM: разбор ответа Overpass оставляет только названные вершины и перевалы', () => {
  const elements = parseOverpassElements({
    elements: [
      { type: 'node', id: 1, lat: 44.9, lon: 35.2, tags: { natural: 'peak', name: '  Гора   Тест ' } },
      { type: 'node', id: 2, lat: 44.91, lon: 35.21, tags: { natural: 'peak' } },
      { type: 'node', id: 3, lat: 44.92, lon: 35.22, tags: { natural: 'saddle', name: 'Перевал' } },
      { type: 'way', id: 4, center: { lat: 44.93, lon: 35.23 }, tags: { mountain_pass: 'yes', name: 'Проход' } },
      { type: 'node', id: 5, lat: 44.94, lon: 35.24, tags: { natural: 'tree', name: 'Дерево' } }
    ]
  })

  assert.deepEqual(
    elements.map((element) => [element.kind, element.name, element.osmId]),
    [
      ['peak', 'Гора Тест', '1'],
      ['pass', 'Перевал', '3'],
      ['pass', 'Проход', '4']
    ]
  )
})

test('OSM: имя подбирается по ближайшему объекту того же вида в пределах 200 м', () => {
  const elements = [
    { kind: 'peak', name: 'Ближняя', lat: 44.9005, lon: 35.2, osmType: 'node', osmId: '1' },
    { kind: 'peak', name: 'Дальняя', lat: 44.904, lon: 35.2, osmType: 'node', osmId: '2' },
    { kind: 'pass', name: 'Перевал', lat: 44.9, lon: 35.2, osmType: 'node', osmId: '3' }
  ]
  const hit = pickOsmName({ kind: 'peak', lat: 44.9, lon: 35.2 }, elements)
  const miss = pickOsmName({ kind: 'peak', lat: 45.5, lon: 35.2 }, elements)

  assert.deepEqual(hit, { name: 'Ближняя', osmType: 'node', osmId: '1' })
  assert.equal(miss, null)
})

// --- База и API меток ------------------------------------------------------

// ВАЖНО: путь к временной базе ставим до первого импорта серверных модулей,
// иначе db.ts откроет рабочую data/app.db и тесты испортят настоящие данные
const tmpRoot = mkdtempSync(join(tmpdir(), 'mt-summits-'))
process.env.DATABASE_PATH = join(tmpRoot, 'summits.db')

const { runMigrations } = await import('../server/db/migrate.ts')
runMigrations()

const { db, tracks: tracksTable, users } = await import('../server/utils/db.ts')
const {
  addTrackSummit,
  deleteTrackSummit,
  listTrackSummits,
  recalculateTrackSummits,
  updateTrackSummit
} = await import('../server/utils/trackSummits.js')

function gpxFromPoints(points) {
  const body = points
    .map(
      ([lon, lat, ele]) =>
        `<trkpt lat="${lat}" lon="${lon}"><ele>${ele}</ele></trkpt>`
    )
    .join('')

  return `<?xml version="1.0"?><gpx version="1.1"><trk><trkseg>${body}</trkseg></trk></gpx>`
}

const now = new Date().toISOString()

db.insert(users)
  .values({
    id: 'owner-1',
    login: 'owner-1',
    passwordHash: 'test',
    username: 'owner-1',
    createdAt: now
  })
  .run()

const peakSegments = [elevations(PEAK_ELEVATIONS)]
const gpxFile = join(tmpRoot, 'track.gpx')
writeFileSync(gpxFile, gpxFromPoints(peakSegments[0]))

db.insert(tracksTable)
  .values({
    id: 'track-1',
    userId: 'owner-1',
    name: 'Трек с вершиной',
    gpxPath: gpxFile,
    createdAt: now,
    updatedAt: now
  })
  .run()

test('метки: ручное добавление, переименование и удаление только владельцем', async () => {
  const added = await addTrackSummit('owner-1', 'track-1', {
    kind: 'peak',
    name: 'Моя вершина',
    distanceM: 300
  })

  assert.equal(added.kind, 'peak')
  assert.equal(added.name, 'Моя вершина')
  assert.equal(added.nameSource, 'user')
  assert.ok(Number.isFinite(added.elevationM))
  assert.ok(Number.isFinite(added.lat) && Number.isFinite(added.lon))

  const duplicate = await addTrackSummit('owner-1', 'track-1', {
    kind: 'peak',
    name: 'Дубль',
    distanceM: 320
  }).catch((error) => error)
  assert.equal(duplicate.statusCode, 409)

  const foreign = await addTrackSummit('other-1', 'track-1', {
    kind: 'peak',
    name: 'Чужая',
    distanceM: 600
  }).catch((error) => error)
  assert.equal(foreign.statusCode, 404)

  const renamed = updateTrackSummit('owner-1', 'track-1', added.id, { name: 'Новое имя' })
  assert.equal(renamed.name, 'Новое имя')
  assert.equal(renamed.nameSource, 'user')

  assert.equal(listTrackSummits('track-1').length, 1)

  deleteTrackSummit('owner-1', 'track-1', added.id)
  assert.deepEqual(listTrackSummits('track-1'), [])
})

test('метки: пересчёт находит вершину, берёт имя из OSM и хранит ручные правки', async () => {
  const detected = detectSummits(peakSegments)
  const peak = detected.items[0]
  const originalFetch = globalThis.fetch
  let fetchCalls = 0

  globalThis.fetch = async () => {
    fetchCalls += 1

    return {
      ok: true,
      status: 200,
      json: async () => ({
        elements: [
          {
            type: 'node',
            id: 777,
            lat: peak.lat,
            lon: peak.lon,
            tags: { natural: 'peak', name: 'Тестовая гора' }
          }
        ]
      })
    }
  }

  try {
    const first = await recalculateTrackSummits('track-1')
    assert.equal(first.length, 1)
    assert.equal(first[0].name, 'Тестовая гора')
    assert.equal(first[0].nameSource, 'osm')
    assert.equal(fetchCalls, 1)

    const renamed = updateTrackSummit('owner-1', 'track-1', first[0].id, {
      name: 'Своё название'
    })
    assert.equal(renamed.nameSource, 'user')

    // Ручная метка вдалеке от найденной вершины не должна пропасть при пересчёте
    const manual = await addTrackSummit('owner-1', 'track-1', {
      kind: 'pass',
      name: 'Мой перевал',
      distanceM: 900
    })

    const second = await recalculateTrackSummits('track-1')
    assert.equal(fetchCalls, 1, 'кэш ячейки не должен запрашивать Overpass повторно')

    const peakRow = second.find((item) => item.kind === 'peak')
    const passRow = second.find((item) => item.id === manual.id)

    assert.equal(peakRow?.name, 'Своё название')
    assert.equal(peakRow?.nameSource, 'user')
    assert.equal(passRow?.name, 'Мой перевал')
    assert.equal(passRow?.nameSource, 'user')
  } finally {
    globalThis.fetch = originalFetch
  }
})

// Уборку вешаем на выход процесса, а не на after() из node:test: при
// top-level await верхнеуровневый хук after срабатывает раньше асинхронных
// тестов и удаляет GPX с базой прямо посреди проверки
process.on('exit', () => {
  rmSync(tmpRoot, { recursive: true, force: true })
})
