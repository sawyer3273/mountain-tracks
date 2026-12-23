import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail, failFromError } from '../../../../utils/apiResponse'
import { getSessionUser } from '../../../../utils/session'
import { listTrackSummits, updateTrackSummit } from '../../../../utils/trackSummits'

// Переименование метки владельцем трека: имя становится ручным и переживает
// следующие пересчёты вершин
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const id = getRouterParam(event, 'id')
  const body = await readBody(event).catch(() => null)

  try {
    const summit = updateTrackSummit(user.id, id, getRouterParam(event, 'summitId'), {
      name: body?.name
    })

    return { ok: true, summit, summits: listTrackSummits(id) }
  } catch (error) {
    return failFromError(event, error, 'Не удалось переименовать метку')
  }
})
