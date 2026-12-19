import { defineEventHandler, getRouterParam } from 'h3'
import { buildBadgePayload } from '../../../utils/badgeEngine'
import { blockDenied, resolveProfileContext } from '../../../utils/profileRequest'

// Значки публичного профиля: те же правила доступа, что и у статистики.
// Скрытые треки и служебные trackId чужим не отдаём — они нужны только владельцу
export default defineEventHandler(async (event) => {
  const context = await resolveProfileContext(event, getRouterParam(event, 'id'))
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  const denied = blockDenied(event, context, 'showStats', 'Достижения скрыты владельцем профиля')
  if (denied) return denied

  const isOwner = context.access?.isOwner === true

  return buildBadgePayload(context.target.id, {
    includeTrackIds: isOwner,
    includeUnseen: isOwner
  })
})
