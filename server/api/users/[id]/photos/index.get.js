import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../../../utils/apiResponse'
import { findUserById } from '../../../../utils/db'
import { photoPayload } from '../../../../utils/photos'
import { toPublicUser } from '../../../../utils/session'

// Фото и группы другого пользователя: только чтение — по ним на карте рядом с его
// треками появляются маркеры снимков. Открыто без входа, как и треки человека:
// выбрав его в блоке «Пользователи» или открыв /map?user=<id>, снимки видит и гость.
// Файлы отдаёт /api/photos/:id/:variant
export default defineEventHandler(async (event) => {
  const owner = await findUserById(getRouterParam(event, 'id'))
  if (!owner) return fail(event, 404, 'Пользователь не найден')

  return { user: toPublicUser(owner), ...photoPayload(owner.id) }
})
