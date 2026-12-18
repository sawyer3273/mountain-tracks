import { defineEventHandler, getQuery } from 'h3'
import { normalizeUsername, validateUsername } from '#shared/utils/publicProfile'
import { isUsernameTaken } from '../utils/db'
import { getSessionUser } from '../utils/session'

// Проверка свободного username на лету при редактировании профиля.
// Регистр не важен; свой текущий username считается свободным для владельца
export default defineEventHandler(async (event) => {
  const raw = getQuery(event).name
  const username = normalizeUsername(Array.isArray(raw) ? raw[0] : raw)
  const formatError = validateUsername(username)

  if (formatError) return { available: false, username, message: formatError }

  const viewer = await getSessionUser(event)
  const taken = isUsernameTaken(username, viewer?.id ?? null)

  return {
    available: !taken,
    username,
    message: taken ? 'Этот username уже занят' : ''
  }
})
