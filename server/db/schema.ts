import { sql } from 'drizzle-orm'
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

// Схема базы SQLite (файл из DATABASE_PATH, по умолчанию data/app.db).
// Даты храним текстом ISO в UTC: строки такого вида можно сравнивать и сортировать
// без преобразований, поэтому API отдаёт их фронтенду один в один.
// Связи — через внешние ключи с ON DELETE CASCADE: удалили пользователя (или его
// запись) — сессии, токены и треки уходят вместе с ним.

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    // Логин хранится так, как его ввели при регистрации; уникальность — без учёта
    // регистра, поэтому индекс по lower(login)
    login: text('login').notNull(),
    // Соль и хеш scrypt одной строкой: scrypt$<salt>$<hash>
    passwordHash: text('password_hash').notNull(),
    // Email необязателен. Пустая строка хранится как NULL: уникальный индекс в SQLite
    // разрешает сколько угодно NULL, но не две одинаковые строки
    email: text('email'),
    weightKg: real('weight_kg'),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    uniqueIndex('users_login_unique').on(sql`lower(${table.login})`),
    uniqueIndex('users_email_unique').on(table.email)
  ]
)

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Момент истечения сессии в миллисекундах — так его проще сравнивать с Date.now()
    expiresAt: integer('expires_at').notNull(),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt)
  ]
)

// Токены сброса пароля: в базе только SHA-256 от токена, поэтому по файлу базы
// ссылку из письма восстановить нельзя
export const passwordResetTokens = sqliteTable(
  'password_reset_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull(),
    createdAt: text('created_at').notNull()
  },
  (table) => [index('password_reset_tokens_user_id_idx').on(table.userId)]
)

export const tracks = sqliteTable(
  'tracks',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // Дата похода и её источник; у треков прошлой версии даты может не быть
    startedAt: text('started_at'),
    dateSource: text('date_source'),
    // Метрики считает сервер по GPX при загрузке, а не клиент
    distanceKm: real('distance_km').notNull().default(0),
    ascentM: real('ascent_m').notNull().default(0),
    descentM: real('descent_m').notNull().default(0),
    movingTimeMin: real('moving_time_min'),
    // kcal — «всего» (с обменом покоя), kcalActive — без него
    kcal: real('kcal'),
    kcalActive: real('kcal_active'),
    timeEstimated: integer('time_estimated', { mode: 'boolean' }).notNull().default(false),
    // Упрощённая геометрия для обзора всех треков — JSON-текст:
    // bbox = [[minLon, minLat], [maxLon, maxLat]], simplifiedCoords = [[[lon, lat], ...]]
    bbox: text('bbox'),
    simplifiedCoords: text('simplified_coords'),
    // Сам GPX лежит на диске (data/gpx/...), в базе — только путь к нему
    gpxPath: text('gpx_path').notNull(),
    uploadedAt: text('uploaded_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [
    index('tracks_user_id_idx').on(table.userId),
    index('tracks_started_at_idx').on(table.startedAt)
  ]
)

export type User = typeof users.$inferSelect
export type Session = typeof sessions.$inferSelect
export type PasswordResetToken = typeof passwordResetTokens.$inferSelect
export type Track = typeof tracks.$inferSelect
