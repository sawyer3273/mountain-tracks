import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { failFromError } from '../../../utils/apiResponse'
import { listTrackComments } from '../../../utils/comments'
import { getSessionUser } from '../../../utils/session'

// Комментарии к треку: сводка по фото и точкам для маркеров карты плюс лента
// корневых комментариев с ответами. Гости читают публичные треки, скрытые и
// приватные доступны только владельцу, участнику и админу
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)
  const query = getQuery(event)
  const cursor = typeof query.cursor === 'string' ? query.cursor : ''

  try {
    return listTrackComments(viewer, getRouterParam(event, 'id'), { cursor })
  } catch (error) {
    return failFromError(event, error, 'Не удалось загрузить комментарии')
  }
})
