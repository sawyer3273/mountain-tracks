import { existsSync } from 'node:fs'
import { defineConfig } from 'drizzle-kit'

// drizzle-kit не читает .env сам: подхватываем файл, чтобы DATABASE_PATH был тем же,
// что и у сервера. Переменные из окружения (pm2, --env-file) имеют приоритет
if (existsSync('.env')) process.loadEnvFile('.env')

// Схема — server/db/schema.ts, миграции складываем в server/db/migrations:
// их же применяет Nitro-плагин server/plugins/migrate.ts при старте сервера
export default defineConfig({
  dialect: 'sqlite',
  schema: './server/db/schema.ts',
  out: './server/db/migrations',
  dbCredentials: {
    url: process.env.DATABASE_PATH || 'data/app.db'
  },
  strict: true,
  verbose: true
})
