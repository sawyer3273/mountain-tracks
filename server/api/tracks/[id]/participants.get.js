import { defineEventHandler, getRouterParam } from 'h3'
import { failFromError } from '../../../utils/apiResponse'
import { getSessionUser } from '../../../utils/session'
import { listParticipants } from '../../../utils/trackParticipants'

// Участники трека: открыто всем. Очередь заявок видит только владелец,
// остальным она приходит пустой
export default defineEventHandler(async (event) => {
  const viewer = await getSessionUser(event)

  try {
    return listParticipants(getRouterParam(event, 'id'), viewer)
  } catch (error) {
    return failFromError(event, error, 'Не удалось загрузить участников')
  }
})
