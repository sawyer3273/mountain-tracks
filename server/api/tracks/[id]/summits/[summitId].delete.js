import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../../utils/apiResponse'
import { getSessionUser } from '../../../../utils/session'
import { deleteTrackSummit, listTrackSummits } from '../../../../utils/trackSummits'

// Удаление метки владельцем трека: ручную метку пересчёт не вернёт
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const id = getRouterParam(event, 'id')

  try {
    deleteTrackSummit(user.id, id, getRouterParam(event, 'summitId'))

    return { ok: true, summits: listTrackSummits(id) }
  } catch (error) {
    return failFromError(event, error, 'Не удалось удалить метку')
  }
})
