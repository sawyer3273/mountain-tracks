import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../utils/apiResponse'
import { getSessionUser } from '../../../utils/session'
import { findTrackById } from '../../../utils/trackStorage'
import { trackAccess } from '../../../utils/trackAccess'
import { listParticipants } from '../../../utils/trackParticipants'

// Участники трека: публичный трек открыт всем, закрытый — только своим.
// Очередь заявок видит только владелец, остальным она приходит пустой
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)
  const trackId = getRouterParam(event, 'id')
  const track = findTrackById(trackId)

  if (!track || !trackAccess(track, viewer).allowed) {
    return fail(event, 404, 'Трек не найден')
  }

  try {
    return listParticipants(trackId, viewer)
  } catch (error) {
    return failFromError(event, error, 'Не удалось загрузить участников')
  }
})
