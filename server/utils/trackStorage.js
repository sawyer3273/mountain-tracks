import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { createError } from 'h3'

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

function isTrackMeta(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.id === 'string' &&
    ID_RE.test(value.id) &&
    typeof value.name === 'string' &&
    typeof value.createdAt === 'string' &&
    Number.isFinite(value.lengthKm) &&
    Number.isFinite(value.ascentM)
  )
}

async function readIndex(dir) {
  try {
    const raw = await readFile(join(dir, INDEX_NAME), 'utf8')
    if (!raw.trim()) return []

    const parsed = JSON.parse(raw)

    return Array.isArray(parsed) ? parsed.filter(isTrackMeta) : []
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

// Метрики не обязательны: если пришло что-то нечисловое, пишем 0
function normalizeMetric(value) {
  const number = Number(value)

  return Number.isFinite(number) && number > 0 ? Math.round(number * 100) / 100 : 0
}

// Сколько треков у пользователя: для списка пользователей GPX читать не нужно
export async function countTracks(userId) {
  const tracks = await readIndex(userDir(userId))

  return tracks.length
}

// Список метаданных пользователя, новые треки — первыми
export async function list(userId) {
  const tracks = await readIndex(userDir(userId))

  return tracks.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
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

// Сохраняем исходный GPX и метаданные; id и createdAt генерирует сервер
export async function save(userId, { name, gpx, lengthKm, ascentM } = {}) {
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
  const meta = {
    id,
    name: normalizeName(name),
    createdAt: new Date().toISOString(),
    lengthKm: normalizeMetric(lengthKm),
    ascentM: normalizeMetric(ascentM)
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
