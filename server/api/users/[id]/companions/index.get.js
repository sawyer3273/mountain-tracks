import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { fail } from '../../../../utils/apiResponse'
import { listCompanions } from '../../../../utils/companions'
import { parseFriendsLimit, profileSocialInfo } from '../../../../utils/friends'
import { resolveProfileContext } from '../../../../utils/profileRequest'

// «С кем ходил» в публичном профиле: список с пагинацией и поиском.
// Видимость блока проверяется здесь, скрытые профили и отказы — в listCompanions
export default defineEventHandler(async (event) => {
  const context = await resolveProfileContext(event, getRouterParam(event, 'id'))
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  const isOwner = Boolean(context.access?.isOwner)
  const social = profileSocialInfo(context.target, context.viewer, isOwner)
  if (!social.companions.canViewList) {
    return fail(event, 403, 'Список «С кем ходил» скрыт владельцем профиля')
  }

  const query = getQuery(event)

  return {
    ok: true,
    ...listCompanions(context.target, {
      cursor: typeof query.cursor === 'string' ? query.cursor : undefined,
      q: typeof query.q === 'string' ? query.q : undefined,
      limit: parseFriendsLimit(query.limit)
    })
  }
})
