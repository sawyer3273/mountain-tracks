import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { isTrackVisibility } from '#shared/utils/trackVisibility'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { updateName, updateVisibility } from '../../utils/trackStorage'

// Правка своего трека из списка — и на карте, и в 3D-обзоре: название и видимость
// для виджетов. Меняется только строка в базе: GPX и посчитанные метрики не трогаем
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  const id = getRouterParam(event, 'id')

  const rename = typeof body?.name === 'string'
  const show = typeof body?.visibility === 'string'

  if (!rename && !show) return fail(event, 400, 'Укажите название трека или видимость')

  // Пустое имя не принимаем: название есть у каждого трека, и по нему его ищут в списке
  if (rename && !body.name.trim()) return fail(event, 400, 'Укажите название трека')

  if (show && !isTrackVisibility(body.visibility)) {
    return fail(event, 400, 'Неизвестная видимость трека')
  }

  let track = null

  if (rename) track = await updateName(user.id, id, body.name)
  if (show) track = await updateVisibility(user.id, id, body.visibility)

  if (!track) return fail(event, 404, 'Трек не найден')

  return { ok: true, track }
})

