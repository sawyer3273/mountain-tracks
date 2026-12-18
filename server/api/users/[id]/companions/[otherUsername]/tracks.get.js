import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../../../../utils/apiResponse'
import { commonTracks, isListedCompanion } from '../../../../../utils/companions'
import { profileSocialInfo } from '../../../../../utils/friends'
import { findUserByUsername } from '../../../../../utils/profile'
import { resolveProfileContext } from '../../../../../utils/profileRequest'

// Общие треки пары из блока «С кем ходил»: приватные и скрытые треки
// отдаются только тем, у кого есть доступ (владелец, участник, админ)
export default defineEventHandler(async (event) => {
  const context = await resolveProfileContext(event, getRouterParam(event, 'id'))
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  const isOwner = Boolean(context.access?.isOwner)
  const social = profileSocialInfo(context.target, context.viewer, isOwner)
  if (!social.companions.canViewList) {
    return fail(event, 403, 'Список «С кем ходил» скрыт владельцем профиля')
  }

  const companion = findUserByUsername(getRouterParam(event, 'otherUsername'))
  if (!companion || !isListedCompanion(context.target, companion)) {
    return fail(event, 404, 'Пользователь не найден в списке «С кем ходил»')
  }

  return { ok: true, ...commonTracks(context.target, companion, context.viewer) }
})
