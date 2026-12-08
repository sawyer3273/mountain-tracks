import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createError } from 'h3'

// Токены сброса пароля лежат отдельно от пользователей: data/password-resets.json.
// Путь можно переопределить переменной окружения PASSWORD_RESETS_FILE (удобно для тестов)
const RESETS_FILE =
  process.env.PASSWORD_RESETS_FILE || join(process.cwd(), 'data', 'password-resets.json')

export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000

// В файле храним только SHA-256 хэш токена: даже прочитав файл, ссылку из письма
// восстановить нельзя
function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

// Записи выполняем по очереди: два одновременных запроса не должны испортить файл
let writeQueue = Promise.resolve()

function withWriteLock(task) {
  const result = writeQueue.then(task, task)
  writeQueue = result.then(
    () => undefined,
    () => undefined
  )

  return result
}

function isStoredReset(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.userId === 'string' &&
    typeof value.tokenHash === 'string' &&
    Number.isFinite(value.expiresAt)
  )
}

async function readResets() {
  try {
    const raw = await readFile(RESETS_FILE, 'utf8')
    if (!raw.trim()) return []

    const parsed = JSON.parse(raw)

    return Array.isArray(parsed) ? parsed.filter(isStoredReset) : []
  } catch (error) {
    // Файла ещё нет — ни одного сброса не запрашивали
    if (error?.code === 'ENOENT') return []

    // Битый JSON не считаем пустым списком молча: иначе токены «терялись» бы незаметно
    if (error instanceof SyntaxError) {
      throw createError({
        statusCode: 500,
        message: `Файл токенов сброса пароля повреждён: ${RESETS_FILE}`
      })
    }

    throw error
  }
}

// Атомарная запись: временный файл + rename, чтобы не оставить половину JSON
async function writeResets(resets) {
  await mkdir(dirname(RESETS_FILE), { recursive: true })

  const tmpFile = `${RESETS_FILE}.${randomUUID()}.tmp`
  await writeFile(tmpFile, `${JSON.stringify(resets, null, 2)}\n`, { mode: 0o600 })
  await rename(tmpFile, RESETS_FILE)
}

// Новый токен вместо всех предыдущих токенов пользователя: старая ссылка перестаёт работать.
// Наружу отдаём сам токен — он нужен только для ссылки в письме, в файле его нет
export async function createResetToken(userId) {
  const token = randomBytes(32).toString('hex')
  const tokenHash = hashToken(token)

  await withWriteLock(async () => {
    const now = Date.now()
    // Заодно выбрасываем просроченные записи, чтобы файл не рос бесконечно
    const rest = (await readResets()).filter(
      (reset) => reset.userId !== userId && reset.expiresAt > now
    )

    rest.push({ userId, tokenHash, expiresAt: now + RESET_TOKEN_TTL_MS })
    await writeResets(rest)
  })

  return token
}

// Проверяем токен и сразу удаляем запись: ссылка одноразовая.
// Возвращаем userId или null, если токен неизвестен или просрочен
export async function consumeResetToken(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return null

  const tokenHash = hashToken(token)

  return withWriteLock(async () => {
    const now = Date.now()
    const resets = await readResets()
    const found = resets.find((reset) => reset.tokenHash === tokenHash)
    const rest = resets.filter((reset) => reset.tokenHash !== tokenHash && reset.expiresAt > now)

    // Пишем, только если что-то меняется: найденный токен или просроченные записи
    if (found || rest.length !== resets.length) await writeResets(rest)

    return found && found.expiresAt > now ? found.userId : null
  })
}
