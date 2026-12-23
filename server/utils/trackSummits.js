import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { createError } from 'h3'
import { and, asc, eq } from 'drizzle-orm'
import {
  SUMMIT_KINDS,
  SUMMIT_NAME_MAX_LENGTH,
  detectSummits,
  summitPointAtDistance
} from '#shared/utils/summits'
// Явные расширения: модуль импортирует и бэкфилл под обычным node
import { db, trackSummits as trackSummitsTable, tracks as tracksTable } from './db.ts'
import { parseGpxPoints } from './gpxPoints.js'
import { findSummitNames } from './summitOsm.js'

// Вершины и перевалы трека: расчёт по GPX (shared/utils/summits.js), имена из
// OpenStreetMap (summitOsm.js) и ручные правки владельца. Хранятся в таблице
// track_summits. Пересчёт идёт в фоне после загрузки трека и после правки точек:
// ответ пользователю не ждёт Overpass, а страница получает уже готовые метки.
// Пересчёт одного трека никогда не идёт параллельно сам с собой: задачи встают
// в очередь по id трека.

// Ручная метка переживает пересчёт, если новая автоматическая точка встала
// ближе этого расстояния от прежней
const USER_MARK_MATCH_M = 250
// Две ручные метки одного вида ближе этого расстояния — дубль
const MANUAL_DUPLICATE_M = 100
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

// Метка для API: служебные osm_type/osm_id и track_id клиенту не нужны
function publicSummit(row) {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    nameSource: row.nameSource,
    elevationM: Number.isFinite(row.elevationM) ? Math.round(row.elevationM) : null,
    prominenceM: Number.isFinite(row.prominenceM) ? Math.round(row.prominenceM) : null,
    distanceM: row.distanceM,
    lat: row.lat,
    lon: row.lon
  }
}

export function listTrackSummits(trackId) {
  const id = String(trackId ?? '')
  if (!id) return []

  return db
    .select()
    .from(trackSummitsTable)
    .where(eq(trackSummitsTable.trackId, id))
    .orderBy(asc(trackSummitsTable.distanceM), asc(trackSummitsTable.kind))
    .all()
    .map(publicSummit)
}

// Ручная метка, подходящая к найденной автоматической: тот же вид и рядом по
// расстоянию. Возвращает строку или null
function matchUserRow(userRows, usedIds, item) {
  let best = null

  for (const row of userRows) {
    if (usedIds.has(row.id) || row.kind !== item.kind) continue

    const delta = Math.abs(row.distanceM - item.distanceM)
    if (delta > USER_MARK_MATCH_M) continue
    if (!best || delta < best.delta) best = { row, delta }
  }

  return best?.row ?? null
}

// Имена из Overpass: сбой внешнего сервиса не должен отменять расчёт вершин
async function safeFindOsmNames(items) {
  if (!items.length) return []

  try {
    return await findSummitNames(items.map(({ kind, lat, lon }) => ({ kind, lat, lon })))
  } catch (error) {
    logError('Не удалось получить названия из OSM', error)

    return items.map(() => null)
  }
}

// Поставить пересчёт трека в очередь. Промис нужен бэкфиллу и тестам; обычные
// вызовы из trackStorage не ждут результата, ошибка уходит только в лог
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

// Полный пересчёт меток трека по GPX. Ручные метки (name_source = user) остаются:
// совпавшие с найденными получают новые координаты, остальные сохраняются как есть.
// Без высот в треке автоматические метки убираются, ручные остаются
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

  const detected = detectSummits(parseGpxPoints(gpx, 1))
  const existing = db
    .select()
    .from(trackSummitsTable)
    .where(eq(trackSummitsTable.trackId, id))
    .all()
  const userRows = existing.filter((row) => row.nameSource === 'user')
  const now = new Date().toISOString()
  const rows = []
  const usedUserRows = new Set()

  if (detected.available) {
    const osmNames = await safeFindOsmNames(detected.items)

    detected.items.forEach((item, index) => {
      const userRow = matchUserRow(userRows, usedUserRows, item)

      if (userRow) {
        usedUserRows.add(userRow.id)
        rows.push({
          ...userRow,
          kind: item.kind,
          distanceM: item.distanceM,
          lat: item.lat,
          lon: item.lon,
          elevationM: item.elevationM,
          prominenceM: item.prominenceM,
          updatedAt: now
        })

        return
      }

      const osm = osmNames[index]

      rows.push({
        id: randomUUID(),
        trackId: id,
        kind: item.kind,
        name: osm?.name || item.name,
        nameSource: osm?.name ? 'osm' : 'auto',
        elevationM: item.elevationM,
        prominenceM: item.prominenceM,
        distanceM: item.distanceM,
        lat: item.lat,
        lon: item.lon,
        osmType: osm?.osmType ?? null,
        osmId: osm?.osmId ?? null,
        createdAt: now,
        updatedAt: now
      })
    })
  }

  // Ручные метки, не совпавшие с найденными, остаются: их ставил человек,
  // и при правке точек трека они пропадать не должны
  for (const row of userRows) {
    if (usedUserRows.has(row.id)) continue
    rows.push({ ...row, updatedAt: now })
  }

  // Уникальный индекс (track_id, kind, distance_m) не пропустит две метки одного
  // вида на одном расстоянии — вторую просто пропускаем
  const seen = new Set()
  const values = []

  for (const row of rows) {
    const key = `${row.kind}:${row.distanceM}`
    if (seen.has(key)) continue
    seen.add(key)
    values.push(row)
  }

  db.transaction((tx) => {
    tx.delete(trackSummitsTable).where(eq(trackSummitsTable.trackId, id)).run()
    if (values.length) tx.insert(trackSummitsTable).values(values).run()
  })

  return listTrackSummits(id)
}

function cleanSummitName(value) {
  if (typeof value !== 'string') return ''

  return value.trim().replace(/\s+/g, ' ')
}

function isUniqueError(error) {
  const code = String(error?.code ?? '')

  return code.startsWith('SQLITE_CONSTRAINT') || /UNIQUE constraint failed/i.test(String(error?.message))
}

function ownedTrack(userId, trackId) {
  const id = String(trackId ?? '')
  const ownerId = String(userId ?? '')
  if (!id || !ownerId) return null

  return (
    db
      .select()
      .from(tracksTable)
      .where(and(eq(tracksTable.id, id), eq(tracksTable.userId, ownerId)))
      .get() ?? null
  )
}

// GPX своего трека: правки меток разрешены только владельцу, чужой трек — 404
async function readOwnedGpx(userId, trackId) {
  const row = ownedTrack(userId, trackId)
  if (!row) throw createError({ statusCode: 404, message: 'Трек не найден' })

  const file = gpxFilePath(row.gpxPath)
  let gpx = null

  if (file) {
    try {
      gpx = await readFile(file, 'utf8')
    } catch {
      gpx = null
    }
  }

  if (!gpx) throw createError({ statusCode: 404, message: 'Файл трека не найден' })

  return { row, gpx }
}

// Добавить вершину или перевал вручную: владелец присылает вид, название и
// расстояние от старта, а координаты и высоту сервер берёт с профиля трека
export async function addTrackSummit(userId, trackId, input) {
  const kind = SUMMIT_KINDS.includes(input?.kind) ? input.kind : null
  if (!kind) throw createError({ statusCode: 400, message: 'Неизвестный вид метки' })

  const name = cleanSummitName(input?.name)
  if (!name) throw createError({ statusCode: 400, message: 'Укажите название' })
  if (name.length > SUMMIT_NAME_MAX_LENGTH) {
    throw createError({
      statusCode: 400,
      message: `Название не длиннее ${SUMMIT_NAME_MAX_LENGTH} символов`
    })
  }

  const distanceM = Number(input?.distanceM)
  if (!Number.isFinite(distanceM) || distanceM < 0) {
    throw createError({ statusCode: 400, message: 'Укажите расстояние от старта' })
  }

  const { row, gpx } = await readOwnedGpx(userId, trackId)
  const point = summitPointAtDistance(parseGpxPoints(gpx, 1), distanceM)
  if (!point) throw createError({ statusCode: 400, message: 'В треке нет высот для метки' })

  const existing = db
    .select()
    .from(trackSummitsTable)
    .where(eq(trackSummitsTable.trackId, row.id))
    .all()
  const duplicate = existing.some(
    (item) => item.kind === kind && Math.abs(item.distanceM - point.distanceM) < MANUAL_DUPLICATE_M
  )
  if (duplicate) throw createError({ statusCode: 409, message: 'Такая метка здесь уже есть' })

  const now = new Date().toISOString()
  const item = {
    id: randomUUID(),
    trackId: row.id,
    kind,
    name,
    nameSource: 'user',
    elevationM: point.elevationM,
    prominenceM: null,
    distanceM: point.distanceM,
    lat: point.lat,
    lon: point.lon,
    osmType: null,
    osmId: null,
    createdAt: now,
    updatedAt: now
  }

  try {
    db.insert(trackSummitsTable).values(item).run()
  } catch (error) {
    if (isUniqueError(error)) {
      throw createError({ statusCode: 409, message: 'Такая метка здесь уже есть' })
    }

    throw error
  }

  return publicSummit(item)
}

function ownedSummit(userId, trackId, summitId) {
  const track = ownedTrack(userId, trackId)
  if (!track) throw createError({ statusCode: 404, message: 'Трек не найден' })

  const id = String(summitId ?? '')
  const row = id
    ? db
        .select()
        .from(trackSummitsTable)
        .where(and(eq(trackSummitsTable.id, id), eq(trackSummitsTable.trackId, track.id)))
        .get() ?? null
    : null

  if (!row) throw createError({ statusCode: 404, message: 'Метка не найдена' })

  return row
}

// Переименовать метку: имя становится ручным (name_source = user) и переживает
// следующие пересчёты трека
export function updateTrackSummit(userId, trackId, summitId, input) {
  const name = cleanSummitName(input?.name)
  if (!name) throw createError({ statusCode: 400, message: 'Укажите название' })
  if (name.length > SUMMIT_NAME_MAX_LENGTH) {
    throw createError({
      statusCode: 400,
      message: `Название не длиннее ${SUMMIT_NAME_MAX_LENGTH} символов`
    })
  }

  const row = ownedSummit(userId, trackId, summitId)
  const updated = db
    .update(trackSummitsTable)
    .set({ name, nameSource: 'user', updatedAt: new Date().toISOString() })
    .where(eq(trackSummitsTable.id, row.id))
    .returning()
    .get()

  return publicSummit(updated ?? { ...row, name, nameSource: 'user' })
}

// Удалить метку (и автоматическую, и ручную): при следующем пересчёте
// автоматическая может вернуться, ручная — нет
export function deleteTrackSummit(userId, trackId, summitId) {
  const row = ownedSummit(userId, trackId, summitId)

  db.delete(trackSummitsTable).where(eq(trackSummitsTable.id, row.id)).run()

  return true
}
