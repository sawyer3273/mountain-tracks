import { defineEventHandler, getQuery } from 'h3'
import { parseTrackListFilters } from '#shared/utils/trackDifficulty'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { list as listTracks } from '../../utils/trackStorage'

// Список треков текущего пользователя (только метаданные, без GPX).
// Добавочные фильтры: difficulty=easy,medium, sort=difficulty_asc|difficulty_desc,
// диапазоны distanceMin/distanceMax и ascentMin/ascentMax
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  return { tracks: await listTracks(user.id, parseTrackListFilters(getQuery(event))) }
})
