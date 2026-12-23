import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { asc, eq } from 'drizzle-orm'
import { pickTrackSummits } from '#shared/utils/summits'
// Явное расширение: модуль импортирует и бэкфилл под обычным node
import { db, trackSummits as trackSummitsTable, tracks as tracksTable } from './db.ts'
import { countGpxPoints, parseGpxPoints } from './gpxPoints.js'
import { findNamedPeaksNearTrack } from './summitOsm.js'

// Вершины рядом с треком: именованные вершины OpenStreetMap выше 750 м, к
// которым трек подходит ближе 500 м, не больше 8 на трек (shared/utils/summits.js).
// Список готовит сервер и хранит в таблице track_summits: страница трека не ждёт
// Overpass. Пересчёт идёт в фоне после загрузки трека и после правки его точек;
// одного трека он никогда не идёт параллельно сам с собой — задачи встают в очередь.

// Больше точек трека для расчёта расстояний не нужно: при 4000 точках шаг даже
// на стокилометровом треке — десятки метров, а радиус поиска — сотни метров
const MAX_TRACK_POINTS = 4000
const LOG_PREFIX = '[summits]'

// Очереди пересчёта по id трека: следующая задача ждёт окончания предыдущей
const pending = new Map()

function gpxFilePath(storedPath) {
  if (typeof storedPath !== 'string' || !storedPath) return null

  return isAbsolute(storedPath) ? storedPath : resolve(process.cwd(), storedPath)
}

function logError(message, error) {
  console.error(
    `${LOG_PREFIX} ${message}:`,
    error instanceof Error ? error.message : String(error)
  )
}

// Строка для страницы трека: служебный track_id клиенту не нужен
function publicSummit(row) {
  return {
    id: row.id,
    name: row.name,
    elevationM: row.elevationM,
    distanceM: row.distanceM,
    lat: row.lat,
    lon: row.lon
  }
}

// Готовый список вершин трека: ближайшие к линии идут первыми
export function listTrackSummits(trackId) {
  const id = String(trackId ?? '')
  if (!id) return []

  return db
    .select()
    .from(trackSummitsTable)
    .where(eq(trackSummitsTable.trackId, id))
    .orderBy(asc(trackSummitsTable.distanceM), asc(trackSummitsTable.name))
    .all()
    .map(publicSummit)
}

// Поставить пересчёт трека в очередь. Промис нужен бэкфиллу; обычные вызовы из
// trackStorage не ждут результата, ошибка уходит только в лог
export function scheduleTrackSummits(trackId) {
  const id = String(trackId ?? '')
  if (!id) return Promise.resolve(null)

  const previous = pending.get(id) ?? Promise.resolve()
  const next = previous
    .catch(() => undefined)
    .then(() => recalculateTrackSummits(id))
    .catch((error) => {
      logError(`Не удалось пересчитать вершины трека ${id}`, error)

      return null
    })
    .finally(() => {
      if (pending.get(id) === next) pending.delete(id)
    })

  pending.set(id, next)

  return next
}

// Полный пересчёт вершин трека по GPX: старые строки трека заменяются новым
// списком. Overpass не ответил или файла нет — прежние вершины не трогаем и
// возвращаем null: при следующей правке трека пересчёт повторится
export async function recalculateTrackSummits(trackId) {
  const id = String(trackId ?? '')
  if (!id) return null

  const track = db
    .select({ id: tracksTable.id, gpxPath: tracksTable.gpxPath })
    .from(tracksTable)
    .where(eq(tracksTable.id, id))
    .get()
  if (!track) return null

  const file = gpxFilePath(track.gpxPath)
  let gpx = null

  if (file) {
    try {
      gpx = await readFile(file, 'utf8')
    } catch {
      gpx = null
    }
  }

  if (!gpx) {
    logError(`Нет GPX у трека ${id} — вершины не пересчитаны`, new Error('файл не найден'))

    return null
  }

  // Точки прореживаем до MAX_TRACK_POINTS: для расстояния до вершины этого
  // достаточно, а разбор всего длинного GPX занял бы лишнее время
  const step = Math.max(1, Math.ceil(countGpxPoints(gpx) / MAX_TRACK_POINTS))
  const segments = parseGpxPoints(gpx, step)

  const peaks = await findNamedPeaksNearTrack(segments)
  if (peaks === null) return null

  const picked = pickTrackSummits(peaks, segments)
  const values = picked.map((summit) => ({
    id: randomUUID(),
    trackId: id,
    name: summit.name,
    elevationM: summit.elevationM,
    distanceM: summit.distanceM,
    lat: summit.lat,
    lon: summit.lon
  }))

  db.transaction((tx) => {
    tx.delete(trackSummitsTable).where(eq(trackSummitsTable.trackId, id)).run()
    if (values.length) tx.insert(trackSummitsTable).values(values).run()
  })

  return listTrackSummits(id)
}
