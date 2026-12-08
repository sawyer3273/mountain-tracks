import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { createError } from 'h3'
import {
  DATE_SOURCE_UPLOAD,
  isTrackDateSource,
  sortTracksByDate,
  trackDateIso
} from '#shared/utils/trackDate'
import {
  buildTrackOverview,
  isValidBbox,
  isValidOverviewCoords
} from './trackOverview'

// Треки лежат в файлах: data/tracks/<userId>/index.json + <trackId>.gpx
// Каталог можно переопределить переменной окружения TRACKS_DIR (удобно для тестов)
const TRACKS_DIR = process.env.TRACKS_DIR || join(process.cwd(), 'data', 'tracks')
const INDEX_NAME = 'index.json'

// Идентификаторы (userId и trackId) — только uuid в нижнем регистре: в такие строки
// нельзя подмешать '/' или '..', поэтому выйти за пределы каталога пользователя не получится
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const NAME_MAX_LENGTH = 120
export const MAX_GPX_BYTES = 10 * 1024 * 1024

// Очередь записи на каждый каталог: параллельные запросы не перетирают index.json
const writeLocks = new Map()

function withUserLock(dir, task) {
  const previous = writeLocks.get(dir) ?? Promise.resolve()
  const result = previous.then(task, task)

  writeLocks.set(dir, result.then(
    () => undefined,
    () => undefined
  ))

  return result
}

function invalidId(what) {
  return createError({ statusCode: 400, message: `Некорректный идентификатор ${what}` })
}

// Каталог пользователя. Путь проверяем ещё раз после resolve — на случай будущих правок
function userDir(userId) {
  if (typeof userId !== 'string' || !ID_RE.test(userId)) throw invalidId('пользователя')

  const dir = resolve(TRACKS_DIR, userId)
  const root = resolve(TRACKS_DIR)

  if (!dir.startsWith(`${root}${sep}`)) throw invalidId('пользователя')

  return dir
}

// Путь к GPX-файлу строим только из сгенерированного id — имя от пользователя в путь не попадает
function trackFile(userId, trackId) {
  if (typeof trackId !== 'string' || !ID_RE.test(trackId)) throw invalidId('трека')

  return join(userDir(userId), `${trackId}.gpx`)
}

// Метаданные трека: длина лежит в distanceKm, у треков прошлой версии — в lengthKm.
// Метрики калорий необязательны: у старых треков их нет, карточка считает оценку сама.
// Даты похода у старых треков тоже нет — там остаётся только createdAt.
// coords и bbox — упрощённая линия для обзора всех треков (см. trackOverview.js):
// они живут только в индексе и в ответы со списком треков не попадают
function normalizeTrackMeta(value) {
  const distanceKm = finiteOrNull(value.distanceKm ?? value.lengthKm)

  return {
    id: value.id,
    name: value.name,
    createdAt: value.createdAt,
    // Дата похода: ISO-строка в UTC, источник — gpx, metadata, upload или manual
    startedAt: trackDateIso(value.startedAt),
    dateSource: isTrackDateSource(value.dateSource) ? value.dateSource : null,
    uploadedAt: trackDateIso(value.uploadedAt),
    distanceKm: distanceKm ?? 0,
    ascentM: finiteOrNull(value.ascentM) ?? 0,
    // Время в движении: null, если оно не посчитано (треки до появления метрик)
    movingTimeMin: finiteOrNull(value.movingTimeMin),
    // kcal — «всего» (с обменом покоя), kcalActive — без него
    kcal: finiteOrNull(value.kcal),
    kcalActive: finiteOrNull(value.kcalActive),
    timeEstimated: value.timeEstimated === true,
    // Упрощённая линия: у треков прошлой версии её ещё нет — посчитаем при первом
    // запросе обзора и запишем в индекс
    coords: isValidOverviewCoords(value.coords) ? value.coords : null,
    bbox: isValidBbox(value.bbox) ? value.bbox : null
  }
}

// Метаданные без внутренней геометрии: список треков в API лишних полей не содержит
function toPublicMeta({ coords, bbox, ...meta }) {
  return meta
}

function finiteOrNull(value) {
  const number = Number(value)

  return value === null || value === undefined || !Number.isFinite(number) ? null : number
}

function isTrackMeta(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.id === 'string' &&
    ID_RE.test(value.id) &&
    typeof value.name === 'string' &&
    typeof value.createdAt === 'string'
  )
}

async function readIndex(dir) {
  try {
    const raw = await readFile(join(dir, INDEX_NAME), 'utf8')
    if (!raw.trim()) return []

    const parsed = JSON.parse(raw)

    // Приводим к одному виду: у треков прошлой версии длина лежит в lengthKm,
    // а метрик калорий нет вовсе
    return Array.isArray(parsed) ? parsed.filter(isTrackMeta).map(normalizeTrackMeta) : []
  } catch (error) {
    // Индекса ещё нет — у пользователя просто нет треков
    if (error?.code === 'ENOENT') return []

    // Битый индекс не считаем пустым: иначе список «потерял» бы треки молча
    if (error instanceof SyntaxError) {
      throw createError({ statusCode: 500, message: `Файл индекса треков повреждён: ${dir}` })
    }

    throw error
  }
}

// Атомарная запись: сначала временный файл, потом rename поверх index.json
async function writeIndex(dir, tracks) {
  await mkdir(dir, { recursive: true })

  const tmpFile = join(dir, `${INDEX_NAME}.${randomUUID()}.tmp`)
  await writeFile(tmpFile, `${JSON.stringify(tracks, null, 2)}\n`, { mode: 0o600 })
  await rename(tmpFile, join(dir, INDEX_NAME))
}

function normalizeName(value) {
  const name = typeof value === 'string' ? value.trim() : ''

  if (!name) throw createError({ statusCode: 400, message: 'Укажите название трека' })

  return name.length > NAME_MAX_LENGTH ? name.slice(0, NAME_MAX_LENGTH) : name
}

// Метрики считает сервер (computeTrackMetrics), поэтому здесь только страховка
// от нечисловых значений: длина — с точностью до 10 м, остальное — целыми
function normalizeDistance(value) {
  const number = Number(value)

  return Number.isFinite(number) && number > 0 ? Math.round(number * 100) / 100 : 0
}

function normalizeWhole(value) {
  const number = Number(value)

  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0
}

// Калорий может не быть: в профиле не указан вес — тогда пишем null
function normalizeKcal(value) {
  const number = Number(value)

  return Number.isFinite(number) && number > 0 ? Math.round(number / 10) * 10 : null
}

// Сколько треков у пользователя: для списка пользователей GPX читать не нужно
export async function countTracks(userId) {
  const tracks = await readIndex(userDir(userId))

  return tracks.length
}

// Список метаданных пользователя, новые треки — первыми: по дате похода, а у треков
// без неё — по дате записи (см. shared/utils/trackDate.js)
export async function list(userId) {
  const tracks = await readIndex(userDir(userId))

  return sortTracksByDate(tracks).map(toPublicMeta)
}

// Упрощённая линия одного трека по его GPX-файлу; null — файла нет или он не разобрался
async function readOverview(dir, trackId) {
  try {
    const gpx = await readFile(join(dir, `${trackId}.gpx`), 'utf8')
    const { coords, bbox } = buildTrackOverview(gpx)

    return coords.length ? { coords, bbox } : null
  } catch {
    // Файл потерялся или не читается: трек остаётся в списке обзора без линии
    return null
  }
}

// Обзор всех треков: метаданные плюс упрощённая линия и bbox для карты.
// Полные точки не отдаём — они нужны только выбранному треку.
// У треков прошлой версии линии нет: считаем её при первом запросе и складываем
// в индекс, чтобы второй раз GPX уже не читать
export async function overview(userId) {
  const dir = userDir(userId)
  let tracks = await readIndex(dir)
  const missing = tracks.filter((track) => !track.coords || !track.bbox)

  if (missing.length) {
    const built = new Map()

    await Promise.all(
      missing.map(async (track) => {
        const value = await readOverview(dir, track.id)

        if (value) built.set(track.id, value)
      })
    )

    if (built.size) {
      tracks = await withUserLock(dir, async () => {
        // Индекс мог измениться, пока читали файлы: берём свежий и правим только
        // то, что успели посчитать
        const actual = await readIndex(dir)
        let changed = false

        for (const track of actual) {
          const value = built.get(track.id)

          if (!value) continue

          track.coords = value.coords
          track.bbox = value.bbox
          changed = true
        }

        if (changed) await writeIndex(dir, actual)

        return actual
      })
    }
  }

  return sortTracksByDate(tracks).map((track) => ({
    id: track.id,
    name: track.name,
    startedAt: track.startedAt,
    distanceKm: track.distanceKm,
    ascentM: track.ascentM,
    coords: track.coords ?? [],
    bbox: track.bbox
  }))
}

// Метаданные + исходный GPX; null, если трека нет (или файл потерялся)
export async function get(userId, trackId) {
  const file = trackFile(userId, trackId)
  const meta = (await readIndex(userDir(userId))).find((track) => track.id === trackId)

  if (!meta) return null

  try {
    const gpx = await readFile(file, 'utf8')

    return { meta, gpx }
  } catch (error) {
    if (error?.code === 'ENOENT') return null

    throw error
  }
}

// Сохраняем исходный GPX и метаданные; id и даты генерирует сервер.
// metrics приходят из computeTrackMetrics, date — { startedAt, dateSource } из
// discoverStartDate: клиент их не считает
export async function save(userId, { name, gpx, metrics, date } = {}) {
  const dir = userDir(userId)

  if (typeof gpx !== 'string' || !gpx.length) {
    throw createError({ statusCode: 400, message: 'Пустой файл трека' })
  }

  if (Buffer.byteLength(gpx, 'utf8') > MAX_GPX_BYTES) {
    throw createError({
      statusCode: 413,
      message: `Файл трека больше ${MAX_GPX_BYTES / (1024 * 1024)} МБ`
    })
  }

  const id = randomUUID()
  const uploadedAt = new Date().toISOString()
  // Дата похода: найденная в GPX или выбранная в форме. Если даты не нашлось нигде,
  // это момент загрузки — ровно тот же, что и в uploadedAt
  const startedAt =
    date?.dateSource === DATE_SOURCE_UPLOAD
      ? uploadedAt
      : (trackDateIso(date?.startedAt) ?? uploadedAt)
  const meta = {
    id,
    name: normalizeName(name),
    createdAt: uploadedAt,
    // Дата похода и её источник; без даты в GPX это дата загрузки
    startedAt,
    dateSource: isTrackDateSource(date?.dateSource) ? date.dateSource : DATE_SOURCE_UPLOAD,
    uploadedAt,
    distanceKm: normalizeDistance(metrics?.distanceKm),
    ascentM: normalizeWhole(metrics?.ascentM),
    movingTimeMin: normalizeWhole(metrics?.movingTimeMin),
    kcal: normalizeKcal(metrics?.kcal),
    kcalActive: normalizeKcal(metrics?.kcalActive),
    timeEstimated: metrics?.timeEstimated === true,
    // Упрощённая линия и bbox для обзора всех треков: считаем один раз при загрузке,
    // чтобы обзор не разбирал GPX заново на каждый запрос
    ...buildTrackOverview(gpx)
  }

  const file = join(dir, `${id}.gpx`)

  await mkdir(dir, { recursive: true })
  // GPX пишем до индекса: если запись индекса сорвётся, файл удалим ниже
  await writeFile(file, gpx, { mode: 0o600 })

  try {
    await withUserLock(dir, async () => {
      const tracks = await readIndex(dir)
      tracks.push(meta)
      await writeIndex(dir, tracks)
    })
  } catch (error) {
    await rm(file, { force: true })

    throw error
  }

  return meta
}

// Переименование своего трека: меняется только запись в индексе, GPX и все метрики
// остаются прежними. null — если такого трека у пользователя нет
export async function updateName(userId, trackId, name) {
  if (typeof trackId !== 'string' || !ID_RE.test(trackId)) throw invalidId('трека')

  const dir = userDir(userId)
  const nextName = normalizeName(name)

  return withUserLock(dir, async () => {
    const tracks = await readIndex(dir)
    const track = tracks.find((item) => item.id === trackId)

    if (!track) return null

    track.name = nextName
    await writeIndex(dir, tracks)

    return toPublicMeta(track)
  })
}

// Удаляем трек: false, если такого трека у пользователя нет
export async function remove(userId, trackId) {
  const file = trackFile(userId, trackId)
  const dir = userDir(userId)

  return withUserLock(dir, async () => {
    const tracks = await readIndex(dir)
    const rest = tracks.filter((track) => track.id !== trackId)

    if (rest.length === tracks.length) return false

    // Сначала индекс, потом файл: осиротевший .gpx безвреден, «фантом» в списке — нет
    await writeIndex(dir, rest)
    await rm(file, { force: true })

    return true
  })
}
