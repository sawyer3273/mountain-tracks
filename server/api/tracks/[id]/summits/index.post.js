import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail, failFromError } from '../../../../utils/apiResponse'
import { getSessionUser } from '../../../../utils/session'
import { addTrackSummit, listTrackSummits } from '../../../../utils/trackSummits'

// Ручное добавление вершины или перевала: вид, название и расстояние от старта.
// Координаты и высоту сервер берёт с профиля трека. Клиент присылает только
// kind, name и distanceM — числа с профиля клиента не доверяем
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const id = getRouterParam(event, 'id')
  const body = await readBody(event).catch(() => null)

  try {
    const summit = await addTrackSummit(user.id, id, {
      kind: body?.kind,
      name: body?.name,
      distanceM: body?.distanceM
    })

    return { ok: true, summit, summits: listTrackSummits(id) }
  } catch (error) {
    return failFromError(event, error, 'Не удалось добавить метку')
  }
})
