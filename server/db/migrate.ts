import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { db } from '../utils/db.ts'

// Миграции лежат в репозитории рядом со схемой: server/db/migrations/*.sql.
// Путь считаем от корня проекта — так он одинаков в dev и в собранном Nitro-сервере
// (pm2 запускает .output/server/index.mjs из каталога проекта). Если каталог
// переехал, его можно указать переменной окружения MIGRATIONS_DIR
export function migrationsFolder() {
  return resolve(process.cwd(), process.env.MIGRATIONS_DIR || join('server', 'db', 'migrations'))
}

// Накатываем все ещё не применённые миграции. Drizzle ведёт таблицу
// __drizzle_migrations, поэтому повторный вызов ничего не делает
export function runMigrations() {
  const folder = migrationsFolder()

  if (!existsSync(folder)) {
    throw new Error(`Каталог миграций не найден: ${folder}`)
  }

  migrate(db, { migrationsFolder: folder })
}
