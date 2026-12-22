import { defineEventHandler, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { clearCompanionsCache } from '../../utils/companionsCache'
import { clearProfileCache } from '../../utils/profileData'
import { updateOwnProfile } from '../../utils/profile'
import { getSessionUser, toOwnUser } from '../../utils/session'

const STATUS_CODES = {
  'bad-name': 400,
  'bad-bio': 400,
  'bad-region': 400,
  'bad-links': 400,
  'bad-visibility': 400,
  'bad-toggle': 400,
  'bad-privacy': 400,
  'bad-map-style': 400,
  'bad-username': 400,
  'username-taken': 409
}

// Редактирование публичного профиля и настроек приватности. Только по сессии:
// сервер повторяет проверки длины, ссылок, username и приватности
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return fail(event, 400, 'Пустой запрос')
  }

  const result = updateOwnProfile(user, body)
  if (result.status !== 'ok') {
    return fail(
      event,
      STATUS_CODES[result.status] ?? 400,
      result.message ?? 'Не удалось сохранить профиль'
    )
  }

  clearProfileCache()
  clearCompanionsCache()

  return { ok: true, user: toOwnUser(result.user) }
})
