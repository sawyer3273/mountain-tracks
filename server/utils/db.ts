import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { and, eq, lt, ne, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import {
  passwordResetTokens,
  sessions,
  trackParticipants,
  tracks,
  users
} from '../db/schema.ts'

// Единственное место, где открывается база: остальные серверные модули и эндпоинты
// работают через этот helper. Путь к файлу — переменная окружения DATABASE_PATH
// (по умолчанию data/app.db, каталог data/ в Git не попадает).

export * from '../db/schema.ts'

// Путь считаем от корня проекта: и в dev, и в собранном приложении (pm2 запускается
// из каталога проекта) process.cwd() — это корень с data/ и server/
export function resolveDatabasePath() {
  return resolve(process.cwd(), process.env.DATABASE_PATH || 'data/app.db')
}

const databaseFile = resolveDatabasePath()

// Каталог data/ может отсутствовать в свежем клоне — создаём до открытия файла
mkdirSync(dirname(databaseFile), { recursive: true })

function openDatabase() {
  const sqlite = new Database(databaseFile)

  // WAL: читатели не блокируют писателя, данные переживают падение процесса.
  // Внешние ключи в SQLite по умолчанию выключены — без этого ON DELETE CASCADE
  // просто не работал бы
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  // Параллельный запрос подождёт блокировку записи, а не упадёт с SQLITE_BUSY
  sqlite.pragma('busy_timeout = 5000')

  // Встроенный lower() в SQLite понимает только латиницу: «Тест» он оставляет как есть,
  // поэтому поиск по названиям треков без учёта регистра пришлось бы делать в обход базы.
  // Своя функция приводит строку к нижнему регистру так же, как это делает JS
  sqlite.function('mt_lower', { deterministic: true }, (value) =>
    typeof value === 'string' ? value.toLowerCase() : value
  )

  return { sqlite, db: drizzle(sqlite) }
}

// В dev Nitro перезагружает серверные модули: соединение держим в globalThis, чтобы
// HMR не открывал файл базы заново на каждое изменение
type DatabaseHandle = ReturnType<typeof openDatabase>

const globalStore = globalThis as unknown as { __mountainTracksDb?: DatabaseHandle }
const handle: DatabaseHandle = globalStore.__mountainTracksDb ?? openDatabase()
globalStore.__mountainTracksDb = handle

export const sqlite = handle.sqlite
export const db = handle.db
export const databasePath = databaseFile

export type UserRecord = typeof users.$inferSelect
export type SessionRecord = typeof sessions.$inferSelect


// Пользователь по id; null — если такого нет
export function findUserById(id: string): UserRecord | null {
  if (typeof id !== 'string' || !id) return null

  return db.select().from(users).where(eq(users.id, id)).get() ?? null
}

// Логин сравниваем без учёта регистра: в базе он хранится в том виде, как его ввели
export function findUserByLogin(login: string): UserRecord | null {
  const normalized = String(login ?? '').trim().toLowerCase()
  if (!normalized) return null

  return db.select().from(users).where(sql`lower(${users.login}) = ${normalized}`).get() ?? null
}

// Поиск по email нужен для сброса пароля: в базе email уже в нижнем регистре
export function findUserByEmail(email: string): UserRecord | null {
  const normalized = String(email ?? '').trim().toLowerCase()
  if (!normalized) return null

  return db.select().from(users).where(eq(users.email, normalized)).get() ?? null
}

export type CreateUserInput = {
  login: string
  passwordHash: string
  email?: string | null
}

export type CreateUserResult = { user: UserRecord } | { conflict: 'login' | 'email' }

// Какое уникальное поле не прошло: SQLite пишет в тексте ошибки либо имя индекса
// (для индекса по выражению), либо имена колонок
function uniqueConflictKind(error: unknown): 'login' | 'email' | null {
  const message = error instanceof Error ? error.message : String(error)

  if (message.includes('users_login_unique') || message.includes('users.login')) return 'login'
  if (message.includes('users_email_unique') || message.includes('users.email')) return 'email'

  return null
}

// Создаём пользователя. `conflict` возвращается, если логин или email уже заняты:
// проверка и вставка идут под уникальными индексами, поэтому одновременные
// регистрации с одним логином не пройдут
export function createUser({ login, passwordHash, email }: CreateUserInput): CreateUserResult {
  const trimmedLogin = String(login ?? '').trim()
  const normalizedEmail = String(email ?? '').trim().toLowerCase() || null

  if (findUserByLogin(trimmedLogin)) return { conflict: 'login' }

  // Один email — один аккаунт: иначе непонятно, чей пароль менять по письму
  if (normalizedEmail && findUserByEmail(normalizedEmail)) return { conflict: 'email' }

  const user: UserRecord = {
    id: randomUUID(),
    login: trimmedLogin,
    passwordHash,
    email: normalizedEmail,
    weightKg: null,
    createdAt: new Date().toISOString()
  }

  try {
    db.insert(users).values(user).run()
  } catch (error) {
    const conflict = uniqueConflictKind(error)
    if (conflict) return { conflict }

    throw error
  }

  return { user }
}

export type UpdateUserResult =
  | { status: 'ok'; user: UserRecord }
  | { status: 'not-found' }
  | { status: 'taken' }

// Указать или изменить email своему аккаунту
export function updateUserEmail(userId: string, email: string): UpdateUserResult {
  const user = findUserById(userId)
  if (!user) return { status: 'not-found' }

  const normalizedEmail = String(email ?? '').trim().toLowerCase()

  const taken = db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.email, normalizedEmail), ne(users.id, userId)))
    .get()

  if (taken) return { status: 'taken' }

  try {
    db.update(users).set({ email: normalizedEmail }).where(eq(users.id, userId)).run()
  } catch (error) {
    if (uniqueConflictKind(error) === 'email') return { status: 'taken' }

    throw error
  }

  return { status: 'ok', user: { ...user, email: normalizedEmail } }
}

// Вес для оценки калорий: null — «вес не указан». Проверку диапазона делает эндпоинт
export function updateUserWeight(userId: string, weightKg: number | null): UpdateUserResult {
  const user = findUserById(userId)
  if (!user) return { status: 'not-found' }

  const value = typeof weightKg === 'number' && Number.isFinite(weightKg) ? weightKg : null

  db.update(users).set({ weightKg: value }).where(eq(users.id, userId)).run()

  return { status: 'ok', user: { ...user, weightKg: value } }
}

// Новый пароль. Сессии при смене пароля удаляет вызывающий код: после сброса
// все старые cookie должны погаснуть
export function updateUserPassword(userId: string, passwordHash: string): UserRecord | null {
  const user = findUserById(userId)
  if (!user) return null

  db.update(users).set({ passwordHash }).where(eq(users.id, userId)).run()

  return { ...user, passwordHash }
}

// Пользователи вместе с числом треков для блока справа от карты: считает
// база, поэтому GPX-файлы и индексы читать не нужно. includeShared добавляет
// чужие треки, куда человека добавили участником: в своём списке он их видит,
// поэтому и счётчик в списке пользователей должен совпадать с загрузкой по клику
export function listUsersWithTrackCounts({ includeShared = false } = {}) {
  const rows = db
    .select({
      user: users,
      tracksCount: sql<number>`count(${tracks.id})`
    })
    .from(users)
    .leftJoin(tracks, eq(tracks.userId, users.id))
    .groupBy(users.id)
    .all()

  if (!includeShared) return rows

  // Треки участия считаем отдельно и только чужие: свой трек не должен
  // посчитаться дважды. Отклонённая заявка трек для человека закрывает
  const sharedRows = db
    .select({
      userId: trackParticipants.userId,
      tracksCount: sql<number>`count(${tracks.id})`
    })
    .from(trackParticipants)
    .innerJoin(tracks, eq(tracks.id, trackParticipants.trackId))
    .where(
      and(
        ne(trackParticipants.status, 'rejected'),
        ne(tracks.userId, trackParticipants.userId)
      )
    )
    .groupBy(trackParticipants.userId)
    .all()
  const sharedCounts = new Map(
    sharedRows.map((row) => [row.userId, Number(row.tracksCount) || 0])
  )

  return rows.map(({ user, tracksCount }) => ({
    user,
    tracksCount: (Number(tracksCount) || 0) + (sharedCounts.get(user.id) ?? 0)
  }))
}

// Сессии: серверная запись со сроком жизни, в cookie — подписанная ссылка на неё
export function insertSession(userId: string, expiresAt: number): SessionRecord {
  const session: SessionRecord = {
    id: randomUUID(),
    userId,
    expiresAt,
    createdAt: new Date().toISOString()
  }

  db.insert(sessions).values(session).run()

  return session
}

// Живая сессия: просроченную заодно удаляем, чтобы таблица не росла
export function findActiveSession(id: string): SessionRecord | null {
  if (typeof id !== 'string' || !id) return null

  const session = db.select().from(sessions).where(eq(sessions.id, id)).get() ?? null
  if (!session) return null

  if (session.expiresAt <= Date.now()) {
    deleteSession(id)

    return null
  }

  return session
}

export function deleteSession(id: string) {
  if (typeof id !== 'string' || !id) return

  db.delete(sessions).where(eq(sessions.id, id)).run()
}

// Все сессии пользователя: после смены пароля старые cookie перестают работать
export function deleteUserSessions(userId: string) {
  db.delete(sessions).where(eq(sessions.userId, userId)).run()
}

// Токены сброса пароля живут 30 минут и одноразовые
export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000

function hashResetToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

function pruneResetTokens(now: number) {
  db.delete(passwordResetTokens).where(lt(passwordResetTokens.expiresAt, now)).run()
}

// Новый токен вместо всех предыдущих токенов пользователя: старая ссылка перестаёт
// работать. Наружу отдаём сам токен — он нужен только для ссылки в письме
export function createResetToken(userId: string): string {
  const token = randomBytes(32).toString('hex')
  const now = Date.now()

  pruneResetTokens(now)
  db.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId)).run()
  db.insert(passwordResetTokens)
    .values({
      tokenHash: hashResetToken(token),
      userId,
      expiresAt: now + RESET_TOKEN_TTL_MS,
      createdAt: new Date(now).toISOString()
    })
    .run()

  return token
}

// Проверяем токен и сразу удаляем запись: ссылка одноразовая.
// Возвращаем userId или null, если токен неизвестен или просрочен
export function consumeResetToken(token: string): string | null {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return null

  const tokenHash = hashResetToken(token)
  const now = Date.now()
  const found = db
    .select()
    .from(passwordResetTokens)
    .where(eq(passwordResetTokens.tokenHash, tokenHash))
    .get() ?? null

  if (found) {
    db.delete(passwordResetTokens).where(eq(passwordResetTokens.tokenHash, tokenHash)).run()
  }

  pruneResetTokens(now)

  return found && found.expiresAt > now ? found.userId : null
}

