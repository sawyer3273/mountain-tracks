// Пересчёт вершин и перевалов всех треков по сохранённым GPX.
// Скрипт идемпотентный: каждая таблица меток трека собирается заново, ручные
// метки владельца (name_source = user) при этом сохраняются. Имена из Overpass
// подтягиваются по квадратам вокруг треков и кэшируются в памяти процесса.
// Запуск: npm run summits:backfill

import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

// .env читаем сами: скрипт запускается обычным node, а DATABASE_PATH нужен тот же,
// что у сервера. Уже заданные переменные окружения остаются в приоритете
const envFile = resolve(process.cwd(), '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

const { db, tracks: tracksTable } = await import('../server/utils/db.ts')
const { recalculateTrackSummits } = await import('../server/utils/trackSummits.js')

const reportEvery = 50
const rows = db.select({ id: tracksTable.id }).from(tracksTable).all()

let updated = 0
let skipped = 0
let errors = 0
let marks = 0

for (let i = 0; i < rows.length; i++) {
  const row = rows[i]

  try {
    const summits = await recalculateTrackSummits(row.id)

    if (summits === null) {
      skipped += 1
    } else {
      updated += 1
      marks += summits.length
    }
  } catch (error) {
    errors += 1
    console.log(`Ошибка трека ${row.id}: ${error instanceof Error ? error.message : String(error)}`)
  }

  const done = i + 1

  if (done % reportEvery === 0 || done === rows.length) {
    console.log(`Обработано ${done}/${rows.length} (меток всего ${marks}, ошибок ${errors})`)
  }
}

console.log(
  `Готово: всего ${rows.length}, обновлено ${updated}, пропущено ${skipped}, ошибок ${errors}, меток ${marks}`
)
