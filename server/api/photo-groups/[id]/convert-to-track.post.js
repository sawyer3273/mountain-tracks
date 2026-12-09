import { defineEventHandler, getRouterParam, setResponseStatus } from 'h3'
import { fail } from '../../../utils/apiResponse'
import { convertGroupToTrack } from '../../../utils/photoLinking'
import { getSessionUser } from '../../../utils/session'

// Группа фото -> трек: имя группы, линия по точкам снимков, фото переезжают
// к новому треку. Трек сохраняется тем же путём, что и обычная загрузка GPX
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const track = await convertGroupToTrack(user.id, getRouterParam(event, 'id'))
  if (!track) return fail(event, 404, 'Группа не найдена')

  setResponseStatus(event, 201)

  return { ok: true, track }
})
