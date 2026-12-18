import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { fail } from '../../../utils/apiResponse'
import { listFriends, parseFriendsLimit, profileSocialInfo } from '../../../utils/friends'
import { resolveProfileContext } from '../../../utils/profileRequest'

// Друзья в публичном профиле. Видимость списка и счётчика проверяет сервер:
// при закрытом списке — 403, при скрытом счётчике total не раскрываем
export default defineEventHandler(async (event) => {
  const context = await resolveProfileContext(event, getRouterParam(event, 'id'))
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  const isOwner = Boolean(context.access?.isOwner)
  const social = profileSocialInfo(context.target, context.viewer, isOwner)
  if (!social.friends.canViewList) {
    return fail(event, 403, 'Список друзей скрыт владельцем профиля')
  }

  const query = getQuery(event)
  const result = listFriends(context.target, {
    cursor: typeof query.cursor === 'string' ? query.cursor : undefined,
    q: typeof query.q === 'string' ? query.q : undefined,
    limit: parseFriendsLimit(query.limit)
  })

  return {
    ok: true,
    friends: result.friends,
    total: social.friends.count === null ? null : result.total,
    nextCursor: result.nextCursor
  }
})
