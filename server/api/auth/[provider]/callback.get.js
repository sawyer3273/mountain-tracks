import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'
import { isOAuthProvider } from '#shared/utils/oauth'
import { completeOAuth } from '../../../utils/oauth/flow'

// Возврат от провайдера. Это API-обработчик без HTML, сторонних скриптов и
// картинок: он только проверяет state, обменивает код, ставит сессию и
// редиректит на внутренний путь. Заголовки запрещают кеширование и Referer
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  setHeader(event, 'Referrer-Policy', 'no-referrer')

  const provider = getRouterParam(event, 'provider')
  if (!isOAuthProvider(provider)) {
    throw createError({ statusCode: 404, statusMessage: 'Not Found', message: 'Неизвестный способ входа' })
  }

  return completeOAuth(event, provider)
})
