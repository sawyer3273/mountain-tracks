import { readFile } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { eq } from 'drizzle-orm'
import { db, tracks as tracksTable } from './db.ts'
import { DIFFICULTY_CONFIG } from './trackDifficulty.js'
import { refreshBadgesForTrack } from './badgeEngine.js'
import {
  buildDifficultyColumns,
  difficultyErrorColumns
} from './trackDifficultyStore.js'

// Бэкфилл сложности всех треков по сохранённым GPX. Запускается вручную
// (npm run difficulty:backfill), идемпотентен: треки с актуальной версией
// пропускаются, пока version в DIFFICULTY_CONFIG не изменится. Плохие файлы
// не роняют процесс — их id и причина попадают в отчёт, а трек получает
// статус error, чтобы интерфейс показал «не удалось посчитать».

function gpxFilePath(storedPath) {
  if (typeof storedPath !== 'string' || !storedPath) return null

  return isAbsolute(storedPath) ? storedPath : resolve(process.cwd(), storedPath)
}

function isUpToDate(row) {
  return row.difficultyVersion === DIFFICULTY_CONFIG.version && row.difficultyStatus !== 'error'
}

function updateRow(rowId, columns, extra = {}) {
  db.update(tracksTable)
    .set({ ...columns, ...extra })
    .where(eq(tracksTable.id, rowId))
    .run()
}

function errorReason(error) {
  if (error?.code === 'ENOENT') return 'file_missing'
  if (error?.code) return `read_failed:${error.code}`

  return error instanceof Error && error.message ? error.message : 'unknown_error'
}

async function processRow(row, { force = false } = {}) {
  if (!force && isUpToDate(row)) {
    return { id: row.id, updated: false, skipped: true, status: row.difficultyStatus }
  }

  const file = gpxFilePath(row.gpxPath)
  if (!file) {
    const columns = difficultyErrorColumns()
    updateRow(row.id, columns)

    return { id: row.id, updated: true, skipped: false, status: 'error', reason: 'no_gpx_path' }
  }

  let gpx

  try {
    gpx = await readFile(file, 'utf8')
  } catch (error) {
    const columns = difficultyErrorColumns()
    updateRow(row.id, columns)

    return {
      id: row.id,
      updated: true,
      skipped: false,
      status: 'error',
      reason: errorReason(error)
    }
  }

  const built = buildDifficultyColumns(gpx)

  if (built.status === 'error') {
    updateRow(row.id, built.columns)

    return {
      id: row.id,
      updated: true,
      skipped: false,
      status: 'error',
      reason: errorReason(built.error)
    }
  }

  // Набор и сброс уже хранятся в tracks: обновляем их тем же расчётом, чтобы
  // карточка трека и блок сложности показывали одинаковые числа
  const extra =
    built.result && built.result.distanceKm > 0
      ? { ascentM: built.result.ascentM, descentM: built.result.descentM }
      : {}

  updateRow(row.id, built.columns, extra)

  return {
    id: row.id,
    updated: true,
    skipped: false,
    status: built.status,
    result: built.result
  }
}

export async function backfillTrackDifficulty({ onProgress, force = false } = {}) {
  const rows = db
    .select({
      id: tracksTable.id,
      gpxPath: tracksTable.gpxPath,
      difficultyVersion: tracksTable.difficultyVersion,
      difficultyStatus: tracksTable.difficultyStatus
    })
    .from(tracksTable)
    .all()

  const statusCounts = {
    ok: 0,
    no_elevation: 0,
    too_short: 0,
    no_relief: 0,
    error: 0
  }
  const errors = []
  let updated = 0
  let skipped = 0
  let done = 0

  for (const row of rows) {
    let outcome

    try {
      outcome = await processRow(row, { force })
    } catch (error) {
      // Непредвиденный сбой одной строки не должен останавливать остальные
      const columns = difficultyErrorColumns()
      updateRow(row.id, columns)
      outcome = {
        id: row.id,
        updated: true,
        skipped: false,
        status: 'error',
        reason: errorReason(error)
      }
    }

    if (outcome.skipped) skipped += 1
    else updated += 1

    if (outcome.status in statusCounts) statusCounts[outcome.status] += 1
    if (outcome.status === 'error') {
      errors.push({ id: outcome.id, reason: outcome.reason ?? 'unknown_error' })
    }

    done += 1
    if (typeof onProgress === 'function') {
      onProgress({
        done,
        total: rows.length,
        id: row.id,
        updated: !outcome.skipped,
        skipped: outcome.skipped,
        status: outcome.status
      })
    }
  }

  return {
    total: rows.length,
    updated,
    skipped,
    errors,
    statusCounts,
    version: DIFFICULTY_CONFIG.version
  }
}

// Пересчёт одного трека админом: всегда заново, даже если версия совпадает.
// null — трека с таким id нет
export async function recalculateTrackDifficulty(trackId) {
  const row = db
    .select({
      id: tracksTable.id,
      userId: tracksTable.userId,
      gpxPath: tracksTable.gpxPath,
      difficultyVersion: tracksTable.difficultyVersion,
      difficultyStatus: tracksTable.difficultyStatus
    })
    .from(tracksTable)
    .where(eq(tracksTable.id, String(trackId ?? '')))
    .get()

  if (!row) return null

  const outcome = await processRow(row, { force: true })
  refreshBadgesForTrack(row.id, row.userId, { trackIdForAward: row.id })

  return outcome
}
