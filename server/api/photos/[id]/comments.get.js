import { defineEventHandler, getRouterParam } from 'h3'
import { failFromError } from '../../../utils/apiResponse'
import { listPhotoComments } from '../../../utils/comments'
import { getSessionUser } from '../../../utils/session'

// Полная ветка комментариев к фото трека: корни с ответами. Видимость та же,
// что у трека: приватные и скрытые треки снаружи отвечают 404
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)

  try {
    return listPhotoComments(viewer, getRouterParam(event, 'id'))
  } catch (error) {
    return failFromError(event, error, 'Не удалось загрузить комментарии')
  }
})
