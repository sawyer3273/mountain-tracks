// Перенос данных прошлой версии из JSON-файлов в SQLite.
//
// Скрипт идемпотентный: записи вставляются с onConflictDoNothing, поэтому повторный
// запуск ничего не дублирует и не портит. JSON-файлы не удаляются и не меняются —
// они остаются резервной копией, а GPX-файлы вообще не трогаем (в базу попадает
// только путь к ним).
//
// Запуск: npm run db:import

import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

import { packPasswordHash } from '../server/utils/passwords.js'
import { isTrackDateSource, trackDateIso } from '../shared/utils/trackDate.js'

const DATA_DIR = resolve(process.cwd(), 'data')

// .env читаем сами: скрипт запускается обычным node, а переменные нужны те же, что
// у сервера — в первую очередь DATABASE_PATH. Уже заданные переменные окружения
// остаются в приоритете
const envFile = resolve(process.cwd(), '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

// Модули базы импортируем после чтения .env: путь к файлу базы вычисляется при
// первом импорте
const { databasePath, db, findUserById, passwordResetTokens, sessions, tracks, users } =
  await import('../server/utils/db.ts')
const { runMigrations } = await import('../server/db/migrate.ts')

type UnknownRecord = Record<string, unknown>

type Stats = { imported: number; skipped: number }

function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isNotFound(error: unknown) {
  return (error as { code?: string } | null)?.code === 'ENOENT'
}

// JSON читаем терпимо: отсутствующий файл или пустая строка — это «данных нет»
async function readJsonArray(file: string): Promise<unknown[]> {
  try {
    const raw = await readFile(file, 'utf8')
    if (!raw.trim()) return []

    const parsed = JSON.parse(raw)

    return Array.isArray(parsed) ? parsed : []
  } catch (error) {
    if (isNotFound(error)) return []

    // Битый JSON не игнорируем: иначе часть данных молча не перенеслась бы
    throw new Error(`Не удалось прочитать ${file}: ${error instanceof Error ? error.message : error}`)
  }
}

function toFinite(value: unknown): number | null {
  const number = Number(value)

  return value === null || value === undefined || !Number.isFinite(number) ? null : number
}

function toIso(value: unknown, fallback: string): string {
  return typeof value === 'string' && value ? value : fallback
}

function bump(stats: Stats, changes: number) {
  if (changes > 0) stats.imported += 1
  else stats.skipped += 1
}

// Пользователи: в JSON лежали соль и хеш отдельными полями, в базе — одной строкой
// password_hash (формат разбирает verifyPassword)
function importUsers(rows: unknown[]): Stats {
  const stats: Stats = { imported: 0, skipped: 0 }

  for (const value of rows) {
    if (!isRecord(value)) {
      stats.skipped += 1
      continue
    }

    const { id, username, salt, hash } = value

    if (typeof id !== 'string' || !id || typeof username !== 'string' || !username.trim()) {
      stats.skipped += 1
      continue
    }

    if (typeof salt !== 'string' || !salt || typeof hash !== 'string' || !hash) {
      // Без хеша пароля аккаунт бесполезен: пароль всё равно придётся задавать заново
      console.warn(`[import] Пользователь «${username}»: нет соли или хеша, пропущен`)
      stats.skipped += 1
      continue
    }

    const email =
      typeof value.email === 'string' && value.email.trim()
        ? value.email.trim().toLowerCase()
        : null

    const result = db
      .insert(users)
      .values({
        id,
        login: username.trim(),
        passwordHash: packPasswordHash({ salt, hash }),
        email,
        weightKg: toFinite(value.weightKg),
        createdAt: toIso(value.createdAt, new Date().toISOString())
      })
      .onConflictDoNothing()
      .run()

    bump(stats, result.changes)
  }

  return stats
}

// Сессии прошлой версии хранились в подписанной cookie, поэтому файла с ними обычно
// нет. Если data/sessions.json всё же есть — переносим: структура [{ id, userId,
// expiresAt }], просроченные пропускаем
function importSessions(rows: unknown[]): Stats {
  const stats: Stats = { imported: 0, skipped: 0 }
  const now = Date.now()

  for (const value of rows) {
    if (!isRecord(value)) {
      stats.skipped += 1
      continue
    }

    const { id, userId } = value
    const expiresAt = toFinite(value.expiresAt)

    if (
      typeof id !== 'string' ||
      !id ||
      typeof userId !== 'string' ||
      !userId ||
      !expiresAt ||
      expiresAt <= now
    ) {
      stats.skipped += 1
      continue
    }

    // Сессия без пользователя не пройдёт по внешнему ключу
    if (!findUserById(userId)) {
      stats.skipped += 1
      continue
    }

    const result = db
      .insert(sessions)
      .values({
        id,
        userId,
        expiresAt,
        createdAt: toIso(value.createdAt, new Date().toISOString())
      })
      .onConflictDoNothing()
      .run()

    bump(stats, result.changes)
  }

  return stats
}

// Токены сброса пароля: в базе только хеши, формат совпадает с прежним файлом.
// Просроченные не переносим — они всё равно не работают
function importPasswordResets(rows: unknown[]): Stats {
  const stats: Stats = { imported: 0, skipped: 0 }
  const now = Date.now()

  for (const value of rows) {
    if (!isRecord(value)) {
      stats.skipped += 1
      continue
    }

    const { tokenHash, userId } = value
    const expiresAt = toFinite(value.expiresAt)

    if (
      typeof tokenHash !== 'string' ||
      !tokenHash ||
      typeof userId !== 'string' ||
      !userId ||
      !expiresAt ||
      expiresAt <= now ||
      !findUserById(userId)
    ) {
      stats.skipped += 1
      continue
    }

    const result = db
      .insert(passwordResetTokens)
      .values({
        tokenHash,
        userId,
        expiresAt,
        createdAt: toIso(value.createdAt, new Date(expiresAt).toISOString())
      })
      .onConflictDoNothing()
      .run()

    bump(stats, result.changes)
  }

  return stats
}


// Треки: метаданные лежат в data/tracks/<userId>/index.json (массив), сами GPX —
// рядом, в <trackId>.gpx. Файлы не трогаем, в базу пишем путь к ним
async function importTracks(): Promise<Stats & { missingFiles: number }> {
  const stats = { imported: 0, skipped: 0, missingFiles: 0 }
  const tracksDir = join(DATA_DIR, 'tracks')

  if (!existsSync(tracksDir)) return stats

  for (const userId of await readdir(tracksDir)) {
    const userDir = join(tracksDir, userId)
    const indexFile = join(userDir, 'index.json')

    if (!existsSync(indexFile)) continue

    // Трек без пользователя не пройдёт по внешнему ключу: такие каталоги пропускаем
    if (!findUserById(userId)) {
      console.warn(`[import] Каталог треков ${userId}: пользователя нет в базе, каталог пропущен`)
      continue
    }

    for (const value of await readJsonArray(indexFile)) {
      if (!isRecord(value)) {
        stats.skipped += 1
        continue
      }

      const { id, name } = value

      if (typeof id !== 'string' || !id || typeof name !== 'string' || !name) {
        stats.skipped += 1
        continue
      }

      const file = join(userDir, `${id}.gpx`)
      if (!existsSync(file)) stats.missingFiles += 1

      const createdAt = toIso(value.createdAt, new Date().toISOString())
      const coords = Array.isArray(value.coords) ? value.coords : null
      const bbox = Array.isArray(value.bbox) ? value.bbox : null

      const result = db
        .insert(tracks)
        .values({
          id,
          userId,
          name,
          // Даты прошлой версии могли быть пустыми — оставляем null, API это умеет
          startedAt: trackDateIso(value.startedAt),
          dateSource: isTrackDateSource(value.dateSource) ? value.dateSource : null,
          // У треков прошлой версии длина лежала в lengthKm (так же читает trackStorage)
          distanceKm: toFinite(value.distanceKm ?? value.lengthKm) ?? 0,
          ascentM: toFinite(value.ascentM) ?? 0,
          descentM: toFinite(value.descentM) ?? 0,
          movingTimeMin: toFinite(value.movingTimeMin),
          kcal: toFinite(value.kcal),
          kcalActive: toFinite(value.kcalActive),
          timeEstimated: value.timeEstimated === true,
          // Геометрия обзора — JSON-текстом, как её хранит trackStorage
          bbox: bbox ? JSON.stringify(bbox) : null,
          simplifiedCoords: coords ? JSON.stringify(coords) : null,
          // Путь относительный: каталог data/ переносится вместе с проектом
          gpxPath: relative(process.cwd(), file),
          uploadedAt: trackDateIso(value.uploadedAt),
          createdAt,
          updatedAt: createdAt
        })
        .onConflictDoNothing()
        .run()

      bump(stats, result.changes)
    }
  }

  return stats
}

try {
  // Схему готовим сами: импорт может запускаться на пустой базе
  runMigrations()

  const userStats = importUsers(await readJsonArray(join(DATA_DIR, 'users.json')))
  const sessionStats = importSessions(await readJsonArray(join(DATA_DIR, 'sessions.json')))
  const trackStats = await importTracks()
  const resetStats = importPasswordResets(await readJsonArray(join(DATA_DIR, 'password-resets.json')))

  console.log(`Импорт JSON -> SQLite завершён. База: ${databasePath}`)
  console.log(`  пользователи:  добавлено ${userStats.imported}, пропущено ${userStats.skipped}`)
  console.log(`  сессии:        добавлено ${sessionStats.imported}, пропущено ${sessionStats.skipped}`)
  console.log(`  треки:         добавлено ${trackStats.imported}, пропущено ${trackStats.skipped}`)
  console.log(`  сброс пароля:  добавлено ${resetStats.imported}, пропущено ${resetStats.skipped}`)

  if (trackStats.missingFiles) {
    console.warn(
      `  внимание: у ${trackStats.missingFiles} трек(ов) не нашлось GPX-файла — ` +
        'в списке они будут, но открыть их не получится'
    )
  }

  console.log('  JSON-файлы и GPX оставлены на месте и не изменены')
} catch (error) {
  console.error('[import] Импорт не выполнен:', error instanceof Error ? error.message : error)
  process.exitCode = 1
}

