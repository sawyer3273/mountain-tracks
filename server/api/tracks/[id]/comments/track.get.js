import { defineEventHandler, getRouterParam } from 'h3'
import { failFromError } from '../../../../utils/apiResponse'
import { listTrackTargetComments } from '../../../../utils/comments'
import { getSessionUser } from '../../../../utils/session'

// Полная ветка комментариев к самому треку (targetType = track). Видимость та
// же, что у трека: приватные и скрытые снаружи отвечают 404
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)

  try {
    return listTrackTargetComments(viewer, getRouterParam(event, 'id'))
  } catch (error) {
    return failFromError(event, error, 'Не удалось загрузить комментарии')
  }
})
