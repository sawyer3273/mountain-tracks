import { defineEventHandler, getQuery } from 'h3'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { searchTracks } from '../../utils/trackStorage'

// Поиск треков по названию среди всех пользователей: панель списка находит чужой трек,
// не открывая человека в блоке справа. Ответ — только метаданные с именем владельца и
// не больше SEARCH_TRACKS_LIMIT строк, поэтому он не растёт вместе с базой.
// Поиск по всей базе оставляем только для вошедших: гостю для просмотра хватает списка
// пользователей и прямых ссылок на треки
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)
  if (!viewer) return fail(event, 401, 'Требуется вход')

  const { q } = getQuery(event)

  return searchTracks(typeof q === 'string' ? q : '')
})
