import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { asc, eq, inArray } from 'drizzle-orm'
import { pickTrackSummitsWithFallback } from '#shared/utils/summits'
// Явное расширение: модуль импортирует и бэкфилл под обычным node
import { db, trackSummits as trackSummitsTable, tracks as tracksTable } from './db.ts'
import { countGpxPoints, parseGpxPoints } from './gpxPoints.js'
import { findNamedPeaksNearTrack } from './summitOsm.js'

// Вершины рядом с треком: именованные вершины OpenStreetMap выше 750 м, к
// которым трек подходит ближе километра (а если таких нет — ближе трёх), не
// больше 8 на трек (shared/utils/summits.js).
// Список готовит сервер и хранит в таблице track_summits: страница трека не ждёт
// Overpass. Пересчёт идёт в фоне после загрузки трека и после правки его точек;
// одного трека он никогда не идёт параллельно сам с собой — задачи встают в очередь.

// Больше точек трека для расчёта расстояний не нужно: при 4000 точках шаг даже
// на стокилометровом треке — десятки метров, а радиус поиска — километры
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

// Вершины сразу для нескольких треков: id трека → список (ближайшие первыми).
// Один запрос в базу на весь ответ карты — списку, обзору и bbox
export function listSummitsForTrackIds(trackIds) {
  const map = new Map()
  const ids = [
    ...new Set(
      (Array.isArray(trackIds) ? trackIds : [])
        .map((id) => String(id ?? ''))
        .filter(Boolean)
    )
  ]

  if (!ids.length) return map

  const rows = db
    .select()
    .from(trackSummitsTable)
    .where(inArray(trackSummitsTable.trackId, ids))
    .orderBy(asc(trackSummitsTable.distanceM), asc(trackSummitsTable.name))
    .all()

  for (const row of rows) {
    const list = map.get(row.trackId)

    if (list) list.push(publicSummit(row))
    else map.set(row.trackId, [publicSummit(row)])
  }

  return map
}

// Пересчёт не удался (Overpass занят, ответил 502 или 429): пробуем ещё раз
// позже. Публичный Overpass часто перегружен, а сообщить пользователю нечем.
// Таймер не держит процесс и снимается, если трек успели пересчитать заново
const RETRY_DELAY_MS = 60 * 1000
const retryTimers = new Map()

function scheduleRetry(id) {
  if (retryTimers.has(id)) return

  const timer = setTimeout(() => {
    retryTimers.delete(id)
    // Вторая неудача подряд — ждём следующей загрузки или правки трека
    scheduleTrackSummits(id, { retry: false })
  }, RETRY_DELAY_MS)

  timer.unref?.()
  retryTimers.set(id, timer)
}

function cancelRetry(id) {
  const timer = retryTimers.get(id)
  if (!timer) return

  clearTimeout(timer)
  retryTimers.delete(id)
}

// Поставить пересчёт трека в очередь. Промис нужен бэкфиллу; обычные вызовы из
// trackStorage не ждут результата, ошибка уходит только в лог
export function scheduleTrackSummits(trackId, { retry = true } = {}) {
  const id = String(trackId ?? '')
  if (!id) return Promise.resolve(null)

  // Трек пересчитывают заново — прежний отложенный повтор больше не нужен
  cancelRetry(id)

  const previous = pending.get(id) ?? Promise.resolve()
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      const summits = await recalculateTrackSummits(id)

      // null — Overpass не ответил или GPX не прочитан: один отложенный повтор
      if (summits === null && retry) scheduleRetry(id)

      return summits
    })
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

// Сегменты трека для расчёта вершин: GPX с диска, прореженный до MAX_TRACK_POINTS.
// null — файла нет или его не прочитать. Нужно и пересчёту, и диагностике
// (scripts/check-summits.ts), чтобы проверка шла по тем же точкам
export async function loadTrackSummitSegments(gpxPath) {
  const file = gpxFilePath(gpxPath)
  if (!file) return null

  let gpx = null

  try {
    gpx = await readFile(file, 'utf8')
  } catch {
    return null
  }

  if (!gpx) return null

  // Точки прореживаем до MAX_TRACK_POINTS: для расстояния до вершины этого
  // достаточно, а разбор всего длинного GPX занял бы лишнее время
  const step = Math.max(1, Math.ceil(countGpxPoints(gpx) / MAX_TRACK_POINTS))

  return parseGpxPoints(gpx, step)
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

  const segments = await loadTrackSummitSegments(track.gpxPath)

  if (!segments) {
    logError(`Нет GPX у трека ${id} — вершины не пересчитаны`, new Error('файл не найден'))

    return null
  }

  const peaks = await findNamedPeaksNearTrack(segments)
  if (peaks === null) return null

  const picked = pickTrackSummitsWithFallback(peaks, segments)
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
