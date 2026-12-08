import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { updateName } from '../../utils/trackStorage'

// Переименование своего трека из списка — и на карте, и в 3D-обзоре.
// Меняется только индекс с метаданными: GPX и посчитанные метрики не трогаем
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)

  // Пустое имя не принимаем: название есть у каждого трека, и по нему его ищут в списке
  if (typeof body?.name !== 'string' || !body.name.trim()) {
    return fail(event, 400, 'Укажите название трека')
  }

  const track = await updateName(user.id, getRouterParam(event, 'id'), body.name)
  if (!track) return fail(event, 404, 'Трек не найден')

  return { ok: true, track }
})
