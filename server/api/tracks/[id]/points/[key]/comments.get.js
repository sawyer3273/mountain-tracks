import { defineEventHandler, getRouterParam } from 'h3'
import { failFromError } from '../../../../../utils/apiResponse'
import { listPointComments } from '../../../../../utils/comments'
import { getSessionUser } from '../../../../../utils/session'

// Полная ветка комментариев к точке трека. key — «широта,долгота» с точностью
// до 5 знаков (та же точка, что хранится в комментарии и на карте)
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)

  try {
    return listPointComments(
      viewer,
      getRouterParam(event, 'id'),
      getRouterParam(event, 'key')
    )
  } catch (error) {
    return failFromError(event, error, 'Не удалось загрузить комментарии')
  }
})
