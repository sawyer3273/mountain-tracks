// Бэкфилл геометрии треков после миграции 0005: считает числовые границы и две
// версии упрощённой линии (LOD) по сохранённым GPX. Скрипт идемпотентный:
// повторный запуск просто пересчитывает те же поля.
//
// Запуск: npm run db:backfill-geometry

import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

// .env читаем сами: скрипт запускается обычным node, а переменные нужны те же, что
// у сервера — в первую очередь DATABASE_PATH. Уже заданные переменные окружения
// остаются в приоритете
const envFile = resolve(process.cwd(), '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

const { backfillTrackGeometry } = await import('../server/utils/trackGeometryBackfill.js')

const reportEvery = 100
const result = await backfillTrackGeometry({
  onProgress({ done, total, updated }) {
    if (done % reportEvery === 0 || done === total) {
      console.log(`Обработано ${done}/${total} (последний: ${updated ? 'обновлён' : 'пропущен'})`)
    }
  }
})

console.log(
  `Готово: всего ${result.total}, обновлено ${result.updated}, пропущено ${result.skipped}`
)
