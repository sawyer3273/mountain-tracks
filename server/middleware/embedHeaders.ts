import { getQuery, getRequestURL, setHeader, type H3Event } from 'h3'
import { frameAncestorsDirective, readDomainList } from '#shared/utils/widgetDomains'
import { readWidgetKey } from '#shared/utils/widgetKeys'
import { ownHosts } from '../utils/widgetAccess'
import { findWidgetByKey } from '../utils/widgets'

// Заголовки безопасности: наш сайт никому не разрешено встраивать, а страницы
// виджета — только доменам клиента из его настроек. Это второй слой защиты
// после проверки домена в /api/embed: браузер сам не покажет виджет на чужой
// странице, даже если та попытается его вставить
const EMBED_PAGE_PREFIX = '/embed/'
const EMBED_API_PREFIX = '/api/embed/'

function isEmbedRequest(pathname: string): boolean {
  return pathname.startsWith(EMBED_PAGE_PREFIX) || pathname.startsWith(EMBED_API_PREFIX)
}

// Домены из CSP: свои хосты (кабинет показывает предпросмотр) плюс список
// клиента. Схему и порт расставляет frameAncestorsDirective
function frameAncestors(event: H3Event): string {
  const query = getQuery(event)
  const key = readWidgetKey(query.key ?? query.k)
  const hosts = new Set(ownHosts(event))
  const requestUrl = getRequestURL(event)

  if (key) {
    const widget = findWidgetByKey(key)

    if (widget) {
      for (const domain of readDomainList(widget.allowedDomains)) hosts.add(domain)
    }
  }

  return frameAncestorsDirective(hosts, {
    host: requestUrl.hostname ? requestUrl.hostname.toLowerCase() : '',
    port: requestUrl.port
  })
}

export default defineEventHandler((event) => {
  const { pathname } = getRequestURL(event)

  if (!isEmbedRequest(pathname)) {
    setHeader(event, 'x-frame-options', 'DENY')
    setHeader(event, 'content-security-policy', "frame-ancestors 'none'")

    return
  }

  // Встроенную страницу не индексируем: она живёт на чужом сайте и без него
  // бессмысленна, а в поиске должна быть страница клиента
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  // Referrer отдаём без пути: страница виджета по нему узнаёт домен клиента
  setHeader(event, 'referrer-policy', 'strict-origin-when-cross-origin')
  setHeader(event, 'content-security-policy', frameAncestors(event))
})
