// Бэкфилл геометрии всех треков по сохранённым GPX: запускается скриптом
// npm run db:backfill-geometry после миграции 0005, чтобы у старых строк появились
// LOD-версии и числовые границы. Модуль импортирует только файлы с явными
// расширениями: скрипт запускается обычным node, без сборщика Nuxt
import { readFile } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { eq } from 'drizzle-orm'
import { db, tracks as tracksTable } from './db.ts'
import { buildTrackGeometry, geometryColumns } from './trackOverview.js'

// Путь к GPX из базы: относительный считается от корня проекта, как и при загрузке
function gpxFilePath(storedPath) {
  if (typeof storedPath !== 'string' || !storedPath) return null

  return isAbsolute(storedPath) ? storedPath : resolve(process.cwd(), storedPath)
}

export async function backfillTrackGeometry({ onProgress } = {}) {
  const rows = db
    .select({ id: tracksTable.id, gpxPath: tracksTable.gpxPath })
    .from(tracksTable)
    .all()

  let updated = 0
  let skipped = 0

  for (const row of rows) {
    let built = null
    const file = gpxFilePath(row.gpxPath)

    if (file) {
      try {
        const gpx = await readFile(file, 'utf8')
        const geometry = buildTrackGeometry(gpx)

        if (geometry.coords.length) {
          db.update(tracksTable)
            .set({ ...geometryColumns(geometry), updatedAt: new Date().toISOString() })
            .where(eq(tracksTable.id, row.id))
            .run()

          built = geometry
        }
      } catch {
        // Нет файла или GPX не разобрался — строку пропускаем, как и при ленивом пересчёте
      }
    }

    if (built) updated += 1
    else skipped += 1

    if (typeof onProgress === 'function') {
      onProgress({ done: updated + skipped, total: rows.length, id: row.id, updated: Boolean(built) })
    }
  }

  return { total: rows.length, updated, skipped }
}
