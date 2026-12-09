import { defineEventHandler, getRequestIP, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { createResetToken, findUserByEmail } from '../../utils/db'
import { EMAIL_INVALID_MESSAGE, isValidEmail, normalizeEmail } from '../../utils/email'
import { isMailConfigured, resolveMailConfig, sendPasswordResetEmail } from '../../utils/mailer'
import { hitLimit } from '../../utils/rateLimit'

const HOUR_MS = 60 * 60 * 1000
const REQUESTS_PER_HOUR = 3

// Ответ одинаковый для известного и неизвестного адреса: иначе по нему можно было бы
// перебирать, у кого есть аккаунт
const GENERIC_MESSAGE = 'Если адрес зарегистрирован, письмо отправлено'
const RATE_LIMIT_MESSAGE = 'Слишком много запросов на сброс пароля. Попробуйте позже.'

// Письмо уходит в фоне: медленный или недоступный SMTP не должен держать форму
// (внутри mailer.js есть таймауты, так что зависнуть навсегда отправка не может)
function sendInBackground(event, task) {
  const promise = Promise.resolve()
    .then(task)
    .catch((error) => {
      // Наружу — тот же нейтральный ответ: сбой отправки не должен раскрывать адрес
      console.error('[auth] Сброс пароля: письмо не отправлено:', error?.message ?? error)
    })

  if (typeof event?.waitUntil === 'function') event.waitUntil(promise)

  return promise
}

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => null)
  const email = normalizeEmail(body?.email)

  // Формат проверяем до всякой отправки: это ошибка ввода, а не подсказка о существовании адреса
  if (!isValidEmail(email)) return fail(event, 400, EMAIL_INVALID_MESSAGE)

  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'

  if (!hitLimit(`forgot:ip:${ip}`, REQUESTS_PER_HOUR, HOUR_MS).allowed) {
    return fail(event, 429, RATE_LIMIT_MESSAGE)
  }

  if (!hitLimit(`forgot:email:${email}`, REQUESTS_PER_HOUR, HOUR_MS).allowed) {
    return fail(event, 429, RATE_LIMIT_MESSAGE)
  }

  try {
    const user = findUserByEmail(email)

    // Письма нет для незарегистрированного адреса, но ответ от этого не меняется
    if (user) {
      // Конфиг читаем сразу: он нужен только из текущего запроса
      const config = resolveMailConfig(event)

      sendInBackground(event, async () => {
        // Токен живёт 30 минут и хранится в базе только хешем
        const token = createResetToken(user.id)

        if (isMailConfigured(config)) {
          await sendPasswordResetEmail(config, {
            to: user.email,
            // В базе колонка login, письму нужно имя пользователя
            username: user.login,
            resetUrl: `${config.siteUrl}/reset-password?token=${token}`
          })
        } else {
          // Сам токен в лог не пишем: без настроенного SMTP отправлять просто некуда
          console.error('[auth] Сброс пароля: SMTP не настроен, письмо не отправлено')
        }
      })
    }
  } catch (error) {
    // Наружу — тот же нейтральный ответ: сбой не должен раскрывать адрес
    console.error('[auth] Сброс пароля: письмо не подготовлено:', error?.message ?? error)
  }

  return { ok: true, message: GENERIC_MESSAGE }
})
