import { defineEventHandler, getQuery, getRouterParam, readBody, sendRedirect, setHeader } from 'h3'
import { isOAuthProvider, normalizeNextPath } from '#shared/utils/oauth'
import { fail } from '../../../utils/apiResponse'
import { beginOAuth } from '../../../utils/oauth/flow'
import { redirectOAuthError } from '../../../utils/oauth/common'
import { getSessionUser } from '../../../utils/session'

// Привязка VK ID или Яндекс ID к текущему аккаунту: та же схема state + PKCE,
// но в подписанной куке отмечается режим link и id владельца сессии. Форма из
// настроек отправляет POST сюда, сервер отвечает редиректом к провайдеру
export default defineEventHandler(async (event) => {
  const provider = getRouterParam(event, 'provider')
  if (!isOAuthProvider(provider)) {
    return fail(event, 404, 'Неизвестный способ входа')
  }

  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  const query = getQuery(event)
  const requestedNext = body?.next ?? query.next
  const next = normalizeNextPath(
    typeof requestedNext === 'string' ? requestedNext : '',
    '/settings/profile'
  )

  const result = beginOAuth(event, provider, { mode: 'link', next, userId: user.id })

  setHeader(event, 'Cache-Control', 'no-store')
  setHeader(event, 'Referrer-Policy', 'no-referrer')

  if (!result.ok) {
    redirectOAuthError(event, { mode: 'link', provider, code: result.code, next })
    return
  }

  return sendRedirect(event, result.url, 302)
})
