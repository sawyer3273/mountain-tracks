import { setResponseStatus } from 'h3'

// Ошибки отдаём обычным JSON: текст для пользователя — по-русски, а в HTTP-статусную
// строку можно писать только латиницу, поэтому статус ставим отдельно от сообщения.
// Клиент получает текст в error.data.message (через $fetch ошибкой становится любой 4xx/5xx)
export function fail(event, statusCode, message) {
  setResponseStatus(event, statusCode)

  return { ok: false, message }
}

// Ошибка из серверной утилиты -> ответ API. Для 4xx отдаём текст как есть (его
// писали для пользователя), для 5xx — общий текст, а подробности только в лог:
// наружу не должны уходить пути к файлам и текст SQL-ошибок
export function failFromError(event, error, fallback) {
  const statusCode = Number(error?.statusCode) || 500

  if (statusCode >= 500) {
    console.error('[api]', error)

    return fail(event, 500, fallback)
  }

  return fail(event, statusCode, error?.message || fallback)
}
