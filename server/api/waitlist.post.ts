import { randomUUID } from 'node:crypto'
import { defineEventHandler, getRequestIP, readBody } from 'h3'
import { fail } from '../utils/apiResponse'
import { db, waitlist } from '../utils/db.ts'
import { EMAIL_INVALID_MESSAGE, isValidEmail, normalizeEmail } from '../utils/email'
import { hitLimit } from '../utils/rateLimit'

const HOUR_MS = 60 * 60 * 1000
const REQUESTS_PER_HOUR = 10
const RATE_LIMIT_MESSAGE = 'Слишком много запросов. Попробуйте позже.'
const SAVED_MESSAGE = 'Готово. Напишем, когда откроем доступ.'

// Ранняя запись с лендинга: проверяем формат почты, сохраняем в SQLite и
// отвечаем JSON. Повторный адрес не ошибка — форма ведёт себя спокойно и
// говорит то же самое, что и при первой отправке
export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => null)
  const email = normalizeEmail(body?.email)

  if (!isValidEmail(email)) return fail(event, 400, EMAIL_INVALID_MESSAGE)

  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'

  if (!hitLimit(`waitlist:ip:${ip}`, REQUESTS_PER_HOUR, HOUR_MS).allowed) {
    return fail(event, 429, RATE_LIMIT_MESSAGE)
  }

  try {
    db.insert(waitlist)
      .values({ id: randomUUID(), email, createdAt: new Date().toISOString() })
      .onConflictDoNothing()
      .run()
  } catch (error) {
    console.error(
      '[waitlist] Не удалось сохранить адрес:',
      error instanceof Error ? error.message : error
    )

    return fail(event, 500, 'Не получилось сохранить адрес. Попробуйте ещё раз.')
  }

  return { ok: true, message: SAVED_MESSAGE }
})
