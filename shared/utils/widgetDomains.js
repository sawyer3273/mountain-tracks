// Домены, которым разрешено встраивать виджет. Модуль общий для сервера и клиента
// (Nuxt подхватывает shared/): кабинет проверяет ввод теми же правилами, по которым
// сервер потом сверяет Origin/Referer чужой страницы.
//
// В списке храним только хост в нижнем регистре: без схемы, порта, пути и «www»-магии.
// `*.example.ru` разрешает и поддомены, и сам example.ru; `*` — любой домен
// (нужен для локальных проверок, в бою его лучше не ставить)

export const MAX_DOMAIN_PATTERNS = 30
export const DOMAIN_INVALID_MESSAGE = 'Домен: например example.ru или *.example.ru'
export const DOMAIN_EMPTY_MESSAGE = 'Укажите хотя бы один домен'

// Шаблон «любой домен»: виджет без привязки к сайту. В кабинете за него
// отвечает отдельный флажок, а в базе он лежит тем же списком — ['*'],
// чтобы проверка доступа и CSP оставались одними и теми же
export const ANY_DOMAIN = '*'

// Схема локальных файлов для CSP: страницу с диска (file:///…/test.html) браузер
// считает отдельной схемой, и звёздочка её не покрывает — приходится писать явно
export const ANY_DOMAIN_FILE_SCHEME = 'file:'

// Хост: буквы, цифры, дефис и точки; метка не начинается и не кончается дефисом.
// Порт, схему и путь отрезаем заранее, поэтому здесь их уже не бывает
const HOST_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/

// Порт отрезаем аккуратно: у IPv6-хоста в скобках он идёт после «]»
function stripPort(text) {
  if (text.startsWith('[')) {
    const end = text.indexOf(']')

    return end < 0 ? '' : text.slice(0, end + 1)
  }

  const colon = text.lastIndexOf(':')

  return colon < 0 ? text : text.slice(0, colon)
}

// Один домен в каноническом виде; пустая строка — это не домен.
// Значение приходит из формы кабинета, из JSON-колонки или из заголовка Origin
export function normalizeDomain(value) {
  let text = String(value ?? '').trim().toLowerCase()

  if (!text) return ''

  if (text === '*') return '*'

  // Схема, учётные данные, путь, query и якорь — всё лишнее
  text = text.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
  text = text.split(/[/?#]/)[0]

  const at = text.lastIndexOf('@')

  if (at >= 0) text = text.slice(at + 1)

  text = stripPort(text)

  if (text.endsWith('.')) text = text.slice(0, -1)

  const wildcard = text.startsWith('*.')
  const host = wildcard ? text.slice(2) : text

  if (!HOST_RE.test(host)) return ''

  return wildcard ? `*.${host}` : host
}

// Хост из заголовка Origin/Referer: браузер присылает полный URL.
// Пусто — заголовка нет или Origin непрозрачный («null»)
export function hostFromOrigin(value) {
  const text = String(value ?? '').trim()

  if (!text || text.toLowerCase() === 'null') return ''

  try {
    return new URL(text).hostname.toLowerCase()
  } catch {
    // Referer иногда приходит не URL-ом: тогда разбираем как домен
    return normalizeDomain(text)
  }
}

// Разрешён ли хост списку шаблонов. Сравнение по «хвосту» с точкой, чтобы
// evil-example.ru не проходил по шаблону example.ru
export function domainAllowed(host, patterns) {
  const target = normalizeDomain(host)

  if (!target) return false

  for (const pattern of Array.isArray(patterns) ? patterns : []) {
    const clean = normalizeDomain(pattern)

    if (!clean) continue
    if (clean === '*') return true
    if (clean === target) return true

    if (clean.startsWith('*.')) {
      const base = clean.slice(2)

      if (target === base || target.endsWith(`.${base}`)) return true
    }
  }

  return false
}

// Список доменов из формы: массив, строка через запятую/пробел или JSON-массив.
// Пустые и непонятные значения отбрасываем, повторы схлопываем.
// «*» перебивает остальные домены: разрешено всё, хранить список рядом незачем
export function parseDomainList(value) {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(/[\s,;]+/)
  const result = []

  for (const item of raw) {
    const normalized = normalizeDomain(item)

    if (normalized === ANY_DOMAIN) return [ANY_DOMAIN]
    if (normalized && !result.includes(normalized)) result.push(normalized)
  }

  return result
}

// Список из JSON-колонки widgets.allowed_domains (старое значение могло быть
// записано и просто текстом — тогда разбираем как текст)
export function readDomainList(value) {
  if (Array.isArray(value)) return parseDomainList(value)

  const text = String(value ?? '').trim()

  if (!text) return []

  try {
    const parsed = JSON.parse(text)

    if (Array.isArray(parsed)) return parseDomainList(parsed)
  } catch {
    // Не JSON — значит список через запятую
  }

  return parseDomainList(text)
}

export function serializeDomainList(list) {
  return JSON.stringify(parseDomainList(list))
}

// Виджет работает на любом сайте: в списке стоит «*».
// Значение принимает и массив из базы, и JSON-строку из колонки, и текст формы
export function allowsAnyDomain(value) {
  return readDomainList(value).includes(ANY_DOMAIN)
}

// Что не так со списком доменов; пустая строка — всё в порядке.
// Проверяем и «совсем не домен»: иначе клиент молча получил бы виджет,
// который не открывается ни на одном сайте
export function domainListProblem(value) {
  const list = parseDomainList(value)

  if (!list.length) return DOMAIN_EMPTY_MESSAGE
  if (list.length > MAX_DOMAIN_PATTERNS) return `Не больше ${MAX_DOMAIN_PATTERNS} доменов`

  return ''
}

// Заготовка нового домена для формы, чтобы «www.» не приходилось стирать руками
export function domainHint(host) {
  const clean = normalizeDomain(host)

  return clean && clean !== '*' ? clean : 'example.ru'
}

// Значение заголовка Content-Security-Policy для страницы виджета: кому браузер
// разрешит показать её в iframe. Схему пишем явно — иначе http-сайт клиента не
// смог бы вставить https-виджет. Порт добавляем только своему хосту из запроса:
// в CSP он сравнивается буквально с 80/443, а без него предпросмотр на
// localhost:3000 браузер блокирует
export function frameAncestorsDirective(hosts, request = {}) {
  const sources = []

  for (const host of hosts) {
    // «Любой домен» — только если клиент сам так захотел. Кроме звёздочки нужна
    // схема file: — с ней сверяются страницы, открытые с диска напрямую
    // (file:///…/test.html). Звёздочка покрывает только сетевые схемы, и без
    // file: браузер рисует в iframe «localhost refused to connect» вместо карты
    if (host === '*') return `frame-ancestors * ${ANY_DOMAIN_FILE_SCHEME}`

    sources.push(`https://${host}`, `http://${host}`)

    if (request.port && host === request.host) {
      sources.push(`https://${host}:${request.port}`, `http://${host}:${request.port}`)
    }
  }

  return sources.length ? `frame-ancestors ${sources.join(' ')}` : "frame-ancestors 'none'"
}
