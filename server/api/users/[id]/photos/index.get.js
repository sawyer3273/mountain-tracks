import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../../../utils/apiResponse'
import { findUserById } from '../../../../utils/db'
import { photoPayload } from '../../../../utils/photos'
import { getSessionUser, toPublicUser } from '../../../../utils/session'

// Фото и группы другого пользователя: только чтение — по ним на карте рядом с его
// треками появляются маркеры снимков. Файлы отдаёт /api/photos/:id/:variant
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)
  if (!viewer) return fail(event, 401, 'Требуется вход')

  const owner = await findUserById(getRouterParam(event, 'id'))
  if (!owner) return fail(event, 404, 'Пользователь не найден')

  return { user: toPublicUser(owner), ...photoPayload(owner.id) }
})
