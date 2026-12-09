import { defineEventHandler } from 'h3'
import { endSession } from '../../utils/session'

// Выход идемпотентен: гасим серверную сессию и удаляем cookie, даже если сессии
// уже нет
export default defineEventHandler((event) => {
  endSession(event)

  return { ok: true }
})
