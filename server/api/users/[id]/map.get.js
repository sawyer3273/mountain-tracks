import { defineEventHandler, getRouterParam } from 'h3'
import { profileMapTracks } from '../../../utils/profileData'
import { blockDenied, resolveProfileContext } from '../../../utils/profileRequest'

// Линии публичных треков для лёгкой карты профиля. Геометрия хранится в базе,
// поэтому GPX читается только для старых треков без упрощённой линии
export default defineEventHandler(async (event) => {
  const context = await resolveProfileContext(event, getRouterParam(event, 'id'))
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  const denied = blockDenied(event, context, 'showMap', 'Карта походов скрыта владельцем профиля')
  if (denied) return denied

  return profileMapTracks(context.target)
})
