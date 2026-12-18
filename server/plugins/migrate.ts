import { runMigrations } from '../db/migrate'
import { ensureProfileUsernames } from '../utils/profile'

// Миграции применяем при старте сервера: база всегда соответствует коду,
// а отдельный шаг «не забудьте выполнить db:migrate» не нужен.
// Ошибку не глотаем: сервер без актуальной схемы работать не должен
export default defineNitroPlugin(() => {
  try {
    runMigrations()
    // Старым пользователям назначаем публичный username из логина. Повторный
    // запуск безопасен: корректные уникальные имена остаются как есть
    ensureProfileUsernames()
  } catch (error) {
    console.error('[db] Не удалось применить миграции:', error instanceof Error ? error.message : error)

    throw error
  }
})
