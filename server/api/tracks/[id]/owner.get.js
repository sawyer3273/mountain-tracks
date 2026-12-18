import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../../utils/apiResponse'
import { toPublicUser } from '../../../utils/session'
import { findTrackOwner } from '../../../utils/trackStorage'

// Владелец трека по его id — открытая справка для ссылок на трек:
// /map?track=<id> и /map?mode=3d&track=<id> открываются и без входа, и под чужим
// аккаунтом. По ответу клиент показывает треки владельца тем же путём, что и
// по ?user=<id> (этот обзор уже открыт всем). Наружу — только публичные поля
export default defineEventHandler((event) => {
  const owner = findTrackOwner(getRouterParam(event, 'id'))
  if (!owner) return fail(event, 404, 'Трек не найден')

  return { user: toPublicUser(owner) }
})
