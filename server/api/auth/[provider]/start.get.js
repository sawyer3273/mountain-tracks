import { createError, defineEventHandler, getQuery, getRouterParam, sendRedirect, setHeader } from 'h3'
import { isOAuthProvider, normalizeNextPath } from '#shared/utils/oauth'
import { beginOAuth } from '../../../utils/oauth/flow'

// Начало входа через VK ID или Яндекс ID: state и PKCE создаются на сервере,
// браузер получает только редирект на страницу провайдера. next — внутренний
// путь сайта для возврата, внешние адреса отбрасываются
export default defineEventHandler((event) => {
  const provider = getRouterParam(event, 'provider')
  if (!isOAuthProvider(provider)) {
    throw createError({ statusCode: 404, statusMessage: 'Not Found', message: 'Неизвестный способ входа' })
  }

  const query = getQuery(event)
  const next = normalizeNextPath(typeof query.next === 'string' ? query.next : '', '/map')
  const result = beginOAuth(event, provider, { mode: 'login', next })

  setHeader(event, 'Cache-Control', 'no-store')
  setHeader(event, 'Referrer-Policy', 'no-referrer')

  if (!result.ok) {
    const params = new URLSearchParams({
      auth_error: result.code,
      provider,
      next
    })

    return sendRedirect(event, `/login?${params.toString()}`, 302)
  }

  return sendRedirect(event, result.url, 302)
})
