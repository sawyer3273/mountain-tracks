import { setResponseStatus } from 'h3'

// Ошибки отдаём обычным JSON: текст для пользователя — по-русски, а в HTTP-статусную
// строку можно писать только латиницу, поэтому статус ставим отдельно от сообщения.
// Клиент получает текст в error.data.message (через $fetch ошибкой становится любой 4xx/5xx)
export function fail(event, statusCode, message) {
  setResponseStatus(event, statusCode)

  return { ok: false, message }
}
