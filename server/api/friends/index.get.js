import { defineEventHandler, getQuery } from 'h3'
import { fail, failFromError } from '../../utils/apiResponse'
import { friendsCounts, listFriendRequests, listFriends, parseFriendsLimit } from '../../utils/friends'
import { getSessionUser } from '../../utils/session'

const TABS = ['friends', 'incoming', 'outgoing']

// Свои друзья и заявки для страницы /friends: друзья по алфавиту, заявки —
// свежие сверху. Вкладка и поиск приходят из query, права проверяет сессия
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const query = getQuery(event)
  const tab = TABS.includes(query.tab) ? query.tab : 'friends'
  const cursor = typeof query.cursor === 'string' ? query.cursor : undefined
  const q = typeof query.q === 'string' ? query.q : undefined
  const limit = parseFriendsLimit(query.limit)

  try {
    const counts = friendsCounts(user.id)

    if (tab === 'friends') {
      const result = listFriends(user, { cursor, q, limit })

      return { ok: true, tab, counts, ...result }
    }

    const result = listFriendRequests(user, tab, { cursor, q, limit })

    return { ok: true, tab, counts, ...result }
  } catch (error) {
    return failFromError(event, error, 'Не удалось загрузить друзей')
  }
})
