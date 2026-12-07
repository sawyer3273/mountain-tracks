import { defineEventHandler } from 'h3'
import { clearSessionCookie } from '../../utils/session'

// Выход идемпотентен: удаляем cookie даже если сессии уже нет
export default defineEventHandler((event) => {
  clearSessionCookie(event)

  return { ok: true }
})
