// Пересчёт значков всех пользователей по уже сохранённым трекам.
// Скрипт идемпотентный: повторный запуск не дублирует ступени, только
// досчитывает недостающие и обновляет прогресс. Запуск: npm run badge:backfill

import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

// .env читаем сами: скрипт запускается обычным node, а DATABASE_PATH нужен тот же,
// что у сервера. Уже заданные переменные окружения остаются в приоритете
const envFile = resolve(process.cwd(), '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

const { recalculateAllUserBadges } = await import('../server/utils/badgeEngine.js')

const reportEvery = 50
const report = recalculateAllUserBadges({
  onProgress({ done, total, newBadges, tracks }) {
    if (done % reportEvery === 0 || done === total) {
      console.log(
        `Обработано ${done}/${total} (последний пользователь: треков ${tracks}, новых ступеней ${newBadges})`
      )
    }
  }
})

console.log(
  `Готово: пользователей ${report.processed}/${report.total}, новых ступеней ${report.newBadges}, ` +
    `просканировано GPX ${report.scannedGpx}, нет файла ${report.missingGpx}, ` +
    `без сложности ${report.missingDifficultyTracks}, ошибок ${report.errors.length}`
)

const newByBadge = Object.entries(report.newByBadge)
if (newByBadge.length) {
  console.log('Новые ступени по значкам:')
  for (const [code, count] of newByBadge) console.log(`  ${code}: ${count}`)
}

if (report.errors.length) {
  console.log('Ошибки:')
  for (const item of report.errors) console.log(`  ${item.userId} — ${item.reason}`)
}
