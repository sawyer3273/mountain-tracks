// Пересчёт сложности всех треков по сохранённым GPX. Скрипт идемпотентный:
// треки с текущей версией формулы пропускаются, а при смене DIFFICULTY_CONFIG.version
// пересчитываются все. Запуск: npm run difficulty:backfill [-- --force]

import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

// .env читаем сами: скрипт запускается обычным node, а DATABASE_PATH нужен тот же,
// что у сервера. Уже заданные переменные окружения остаются в приоритете
const envFile = resolve(process.cwd(), '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

const { backfillTrackDifficulty } = await import('../server/utils/trackDifficultyBackfill.js')

const reportEvery = 100
const force = process.argv.includes('--force')
const result = await backfillTrackDifficulty({
  force,
  onProgress({ done, total, updated, skipped, status }) {
    if (done % reportEvery === 0 || done === total) {
      const action = skipped ? 'пропущен' : updated ? `обновлён (${status})` : 'пропущен'
      console.log(`Обработано ${done}/${total} (последний: ${action})`)
    }
  }
})

console.log(
  `Готово: всего ${result.total}, обновлено ${result.updated}, пропущено ${result.skipped}, ошибок ${result.errors.length}, версия ${result.version}`
)
console.log(
  'Статусы: ' +
    `ok ${result.statusCounts.ok}, ` +
    `no_elevation ${result.statusCounts.no_elevation}, ` +
    `too_short ${result.statusCounts.too_short}, ` +
    `no_relief ${result.statusCounts.no_relief}, ` +
    `error ${result.statusCounts.error}`
)

if (result.errors.length) {
  console.log('Ошибки:')

  for (const item of result.errors) {
    console.log(`  ${item.id} — ${item.reason}`)
  }
}
