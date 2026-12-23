// Пересчёт вершин рядом со всеми треками по сохранённым GPX.
// Нужен трекам, загруженным до появления блока «Вершины рядом»: обычный пересчёт
// идёт только при загрузке трека и правке его точек. Скрипт идемпотентный: список
// вершин трека каждый раз собирается заново, а квадраты Overpass кэшируются в
// памяти процесса, поэтому повторный запуск почти не ходит в сеть.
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
let summitsTotal = 0

for (let i = 0; i < rows.length; i++) {
  const row = rows[i]

  try {
    const summits = await recalculateTrackSummits(row.id)

    // null — Overpass не ответил или GPX потерялся: прежние вершины не тронуты
    if (summits === null) {
      skipped += 1
    } else {
      updated += 1
      summitsTotal += summits.length
    }
  } catch (error) {
    errors += 1
    console.log(`Ошибка трека ${row.id}: ${error instanceof Error ? error.message : String(error)}`)
  }

  const done = i + 1

  if (done % reportEvery === 0 || done === rows.length) {
    console.log(`Обработано ${done}/${rows.length} (вершин всего ${summitsTotal}, ошибок ${errors})`)
  }
}

console.log(
  `Готово: всего ${rows.length}, обновлено ${updated}, пропущено ${skipped}, ошибок ${errors}, вершин ${summitsTotal}`
)
