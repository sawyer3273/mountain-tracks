import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../../utils/apiResponse'
import { getSessionUser } from '../../../../utils/session'
import { trackAccess } from '../../../../utils/trackAccess'
import { findTrackById } from '../../../../utils/trackStorage'
import { listTrackSummits } from '../../../../utils/trackSummits'

// Вершины и перевалы трека для страницы. Чужой закрытый трек не раскрываем:
// 404, как и в публичной странице. canEdit — только владелец
export default defineEventHandler(async (event) => {
  try {
    const viewer = await getSessionUser(event)
    const track = findTrackById(getRouterParam(event, 'id'))
    if (!track) return fail(event, 404, 'Трек не найден')

    const access = trackAccess(track, viewer)
    if (!access.allowed) return fail(event, 404, 'Трек не найден')

    return {
      ok: true,
      summits: listTrackSummits(track.id),
      canEdit: access.isOwner
    }
  } catch (error) {
    return failFromError(event, error, 'Не удалось загрузить вершины трека')
  }
})
