import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createError } from 'h3'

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

// Добавляем пользователя. Возвращает null, если логин уже занят: проверка и запись
// идут под блокировкой, поэтому две регистрации с одним логином не пройдут
export function addUser({ username, salt, hash }) {
  return withWriteLock(async () => {
    const users = await readUsers()
    const normalized = username.trim().toLowerCase()

    if (users.some((user) => user.username.toLowerCase() === normalized)) return null

    const user = {
      id: randomUUID(),
      username,
      salt,
      hash,
      createdAt: new Date().toISOString()
    }

    await writeUsers([...users, user])

    return user
  })
}
