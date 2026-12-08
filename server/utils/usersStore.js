import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createError } from 'h3'
import { normalizeEmail } from './email'

// Пока пользователей немного, держим их в JSON-файле рядом с проектом.
// Путь можно переопределить переменной окружения USERS_FILE
const USERS_FILE = process.env.USERS_FILE || join(process.cwd(), 'data', 'users.json')

// Записи выполняем по очереди: две одновременные регистрации не должны испортить файл
let writeQueue = Promise.resolve()

function withWriteLock(task) {
  const result = writeQueue.then(task, task)
  writeQueue = result.then(
    () => undefined,
    () => undefined
  )

  return result
}

// Данные из файла проверяем: туда мог попасть мусор после ручной правки
function isStoredUser(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.id === 'string' &&
    typeof value.username === 'string' &&
    typeof value.salt === 'string' &&
    typeof value.hash === 'string'
  )
}

export async function readUsers() {
  try {
    const raw = await readFile(USERS_FILE, 'utf8')
    if (!raw.trim()) return []

    const parsed = JSON.parse(raw)

    return Array.isArray(parsed) ? parsed.filter(isStoredUser) : []
  } catch (error) {
    // Файла ещё нет — это нормальное состояние до первой регистрации
    if (error?.code === 'ENOENT') return []

    // Битый JSON не считаем пустой базой: иначе все аккаунты «пропали» бы, а занятые
    // логины можно было бы зарегистрировать заново
    if (error instanceof SyntaxError) {
      throw createError({
        statusCode: 500,
        message: `Файл пользователей повреждён: ${USERS_FILE}`
      })
    }

    throw error
  }
}

export async function writeUsers(users) {
  await mkdir(dirname(USERS_FILE), { recursive: true })

  // Пишем через временный файл и переименование, чтобы не оставить полупустой JSON при сбое
  const tmpFile = `${USERS_FILE}.${randomUUID()}.tmp`
  await writeFile(tmpFile, `${JSON.stringify(users, null, 2)}\n`, { mode: 0o600 })
  await rename(tmpFile, USERS_FILE)
}

export async function findUserById(id) {
  if (typeof id !== 'string' || !id) return null

  const users = await readUsers()

  return users.find((user) => user.id === id) ?? null
}

export async function findUserByUsername(username) {
  const normalized = String(username ?? '').trim().toLowerCase()
  if (!normalized) return null

  const users = await readUsers()

  return users.find((user) => user.username.toLowerCase() === normalized) ?? null
}

// Сравниваем email без учёта регистра: в файле он уже в нижнем, но файл могли править руками
function sameEmail(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()
}

// Поиск по email нужен для сброса пароля
export async function findUserByEmail(email) {
  const normalized = normalizeEmail(email)
  if (!normalized) return null

  const users = await readUsers()

  return users.find((user) => sameEmail(user.email, normalized)) ?? null
}

// Добавляем пользователя. Возвращает { user } либо { conflict }: проверка и запись
// идут под блокировкой, поэтому две регистрации с одним логином или email не пройдут
export function addUser({ username, email, salt, hash }) {
  return withWriteLock(async () => {
    const users = await readUsers()
    const normalized = username.trim().toLowerCase()
    const normalizedEmail = normalizeEmail(email)

    if (users.some((user) => user.username.toLowerCase() === normalized)) {
      return { conflict: 'username' }
    }

    // Один email — один аккаунт: иначе непонятно, чей пароль менять по письму
    if (normalizedEmail && users.some((user) => sameEmail(user.email, normalizedEmail))) {
      return { conflict: 'email' }
    }

    const user = {
      id: randomUUID(),
      username,
      // Поле появляется, только когда email указан: пустых строк в файле не держим
      ...(normalizedEmail ? { email: normalizedEmail } : {}),
      salt,
      hash,
      createdAt: new Date().toISOString()
    }

    await writeUsers([...users, user])

    return { user }
  })
}

// Указать или изменить email существующего пользователя.
// status: 'ok' | 'taken' | 'not-found'
export function updateUserEmail(userId, email) {
  return withWriteLock(async () => {
    const users = await readUsers()
    const index = users.findIndex((user) => user.id === userId)

    if (index === -1) return { status: 'not-found' }

    const normalizedEmail = normalizeEmail(email)

    if (users.some((user, i) => i !== index && sameEmail(user.email, normalizedEmail))) {
      return { status: 'taken' }
    }

    const user = { ...users[index], email: normalizedEmail }
    users[index] = user
    await writeUsers(users)

    return { status: 'ok', user }
  })
}

// Указать, изменить или убрать (weightKg = null) вес для оценки калорий.
// Проверку диапазона делает вызывающий код: здесь только запись
export function updateUserWeight(userId, weightKg) {
  return withWriteLock(async () => {
    const users = await readUsers()
    const index = users.findIndex((user) => user.id === userId)

    if (index === -1) return { status: 'not-found' }

    // Поле появляется, только когда вес указан: пустых значений в файле не держим
    const { weightKg: _previous, ...rest } = users[index]
    const user = Number.isFinite(weightKg) ? { ...rest, weightKg } : rest

    users[index] = user
    await writeUsers(users)

    return { status: 'ok', user }
  })
}

// Меняем пароль и поднимаем версию сессий: все выданные ранее cookie станут недействительны
export function updateUserPassword(userId, { salt, hash }) {
  return withWriteLock(async () => {
    const users = await readUsers()
    const index = users.findIndex((user) => user.id === userId)

    if (index === -1) return null

    const current = users[index]
    const user = {
      ...current,
      salt,
      hash,
      sessionVersion: (Number.isInteger(current.sessionVersion) ? current.sessionVersion : 0) + 1
    }

    users[index] = user
    await writeUsers(users)

    return user
  })
}
