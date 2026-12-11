// Проверка доступа к данным виджета: ключ, активность, план владельца, домен
// страницы и лимиты запросов. Здесь же счётчик показов.
//
// Домен проверяем по хосту, который страница виджета узнала у браузера
// (window.location.ancestorOrigins или document.referrer) и прислала заголовком
// X-MT-Parent-Host: запросы из iframe приходят с нашим же Referer, поэтому
// по нему чужой сайт не отличить от нашего. Прямой запрос к /api/embed/* без
// этого заголовка — не из виджета, и данные ему не нужны.
import { createError, getHeader, getQuery, getRequestIP, getRequestURL, type H3Event } from 'h3'
import { domainAllowed, hostFromOrigin, normalizeDomain, readDomainList } from '#shared/utils/widgetDomains'
import { readWidgetKey } from '#shared/utils/widgetKeys'
import type { Widget } from './db'
import { hitLimit } from './rateLimit'
import { canCreateWidgets, findActiveWidgetByKey, registerWidgetView } from './widgets'

export const PARENT_HOST_HEADER = 'x-mt-parent-host'

// Лимиты на минуту: ключ виджета берём из адреса, поэтому перебор ключей виден
// как много запросов с одного IP. Значения можно поднять переменными окружения
const RATE_WINDOW_MS = 60 * 1000
const RATE_KEY_DEFAULT = 240
const RATE_IP_DEFAULT = 120

function envLimit(name: string, fallback: number): number {
  const value = Number(process.env[name])

  if (!Number.isFinite(value) || value <= 0) return fallback

  return Math.min(Math.round(value), 100000)
}

export function embedRateKeyPerMin(): number {
  return envLimit('EMBED_RATE_KEY_PER_MIN', RATE_KEY_DEFAULT)
}

export function embedRateIpPerMin(): number {
  return envLimit('EMBED_RATE_IP_PER_MIN', RATE_IP_DEFAULT)
}

export function requestIp(event: H3Event): string {
  return getRequestIP(event, { xForwardedFor: true }) || 'unknown'
}

// Ключ виджета из запроса: страница носит его в ?key, подписанные адреса фото — в ?k
export function requestWidgetKey(event: H3Event): string {
  const query = getQuery(event)

  return readWidgetKey(query.key ?? query.k ?? getHeader(event, 'x-mt-widget-key'))
}

// Хост страницы, в которую встроен виджет
export function requestParentHost(event: H3Event): string {
  return normalizeDomain(getHeader(event, PARENT_HOST_HEADER))
}

// Наши собственные хосты: кабинет показывает предпросмотр в iframe, и это
// единственный случай, когда виджет открывается не с сайта клиента
export function ownHosts(event: H3Event): string[] {
  const hosts = new Set<string>()
  const siteHost = hostFromOrigin(process.env.SITE_URL)

  if (siteHost) hosts.add(siteHost)

  try {
    const url = getRequestURL(event)

    if (url.hostname) hosts.add(url.hostname.toLowerCase())
  } catch {
    // Адрес запроса не разобрался — остаётся только SITE_URL
  }

  return [...hosts]
}

function rateError(retryAfterSeconds: number) {
  return createError({
    statusCode: 429,
    message: `Слишком много запросов к виджету. Повторите через ${retryAfterSeconds} с`
  })
}

export type EmbedAccess = {
  widget: Widget
  key: string
  host: string
}

// Доступ к данным виджета или ошибка с понятным текстом.
// Порядок проверок: формат ключа, лимит по IP, поиск виджета, лимит по ключу,
// план владельца, домен страницы
export function assertEmbedAccess(event: H3Event): EmbedAccess {
  const key = requestWidgetKey(event)

  if (!key) throw createError({ statusCode: 400, message: 'Не указан или неверен ключ виджета' })

  const ipLimit = hitLimit(`embed:ip:${requestIp(event)}`, embedRateIpPerMin(), RATE_WINDOW_MS)

  if (!ipLimit.allowed) throw rateError(ipLimit.retryAfterSeconds)

  const found = findActiveWidgetByKey(key)

  // Одинаковый ответ на «нет такого ключа» и «виджет отключён»: иначе по тексту
  // ошибки можно перебирать чужие ключи
  if (!found) throw createError({ statusCode: 403, message: 'Виджет не найден или отключён' })

  const keyLimit = hitLimit(`embed:key:${key}`, embedRateKeyPerMin(), RATE_WINDOW_MS)

  if (!keyLimit.allowed) throw rateError(keyLimit.retryAfterSeconds)

  if (!canCreateWidgets(found.owner)) {
    throw createError({ statusCode: 403, message: 'Виджет недоступен: у владельца нет активного плана' })
  }

  const host = requestParentHost(event)

  if (!host) {
    throw createError({ statusCode: 403, message: 'Не удалось определить домен страницы с виджетом' })
  }

  const own = ownHosts(event)
  const allowed = own.includes(host) || domainAllowed(host, readDomainList(found.widget.allowedDomains))

  if (!allowed) {
    throw createError({ statusCode: 403, message: `Домен ${host} не разрешён для этого виджета` })
  }

  return { widget: found.widget, key, host }
}

// Сколько времени один посетитель не добавляет новый показ: перезагрузка
// страницы и повторные заходы в пределах получаса считаются одним показом
export const VIEW_DEDUPE_MS = 30 * 60 * 1000

// Счётчик показов. Ничего личного не храним: только короткий ключ в памяти
// процесса и строка «виджет + трек + день» в базе
export function markWidgetView(event: H3Event, widgetId: string, trackId: string): boolean {
  const visitor = `${widgetId}|${trackId}|${requestIp(event)}|${String(getHeader(event, 'user-agent') ?? '').slice(0, 80)}`
  const limit = hitLimit(`embed:view:${visitor}`, 1, VIEW_DEDUPE_MS)

  if (!limit.allowed) return false

  registerWidgetView(widgetId, trackId)

  return true
}
