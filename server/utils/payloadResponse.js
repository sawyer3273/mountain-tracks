import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { getHeader, setHeader, setResponseStatus } from 'h3'

// Ответы с большим телом (GPX-файл и точки трека) отдаём сжатыми: XML сжимается
// в 10–14 раз, JSON координат — в 3–4. Файл трека меняется только редактором
// (id при этом остаётся прежним), поэтому сжатое тело кешируем по ключу, но
// сверяем с ETag — он считается по текущему содержимому, и после правки кеш
// пересчитывается. Браузеру разрешаем переиспользовать ответ по ETag.

// Сколько сжатых тел держим в памяти: крупный трек — это ~0.3 МБ после gzip
const CACHE_LIMIT = 12
const gzipCache = new Map()

function etagOf(buffer) {
  return `"${createHash('sha1').update(buffer).digest('base64url')}"`
}

// Сжатое тело из кеша. Совпадение ETag гарантирует, что в кеше лежит именно
// это содержимое: если файл когда-нибудь перезапишут, тело посчитается заново
function gzipFor(key, buffer, etag) {
  const cached = gzipCache.get(key)

  if (cached?.etag === etag) {
    // Освежаем запись в очереди: давно не нужные вытесняются первыми
    gzipCache.delete(key)
    gzipCache.set(key, cached)

    return cached.gzip
  }

  const gzip = gzipSync(buffer, { level: 6 })
  gzipCache.set(key, { etag, gzip })

  while (gzipCache.size > CACHE_LIMIT) {
    gzipCache.delete(gzipCache.keys().next().value)
  }

  return gzip
}

// Браузер прислал ETag, который у нас есть: тело не отправляем вовсе
function isFresh(event, etag) {
  const header = getHeader(event, 'if-none-match')
  if (!header) return false

  const value = String(header).trim()
  if (value === '*') return true

  return value
    .split(',')
    .some((candidate) => candidate.trim().replace(/^W\//, '') === etag)
}

function acceptsGzip(event) {
  return /\bgzip\b/.test(String(getHeader(event, 'accept-encoding') ?? ''))
}

// Отправляем текст сжатым (если браузер умеет) и с ETag.
// no-cache вместо запрета кеша: браузер обязан переспросить, но ответ на такой
// запрос — 304 без тела. Так сессия проверяется на каждом запросе, а мегабайты
// трека повторно не скачиваются
export function sendPayload(event, { key, text, contentType, cacheControl = 'private, no-cache' }) {
  const buffer = Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8')
  const etag = etagOf(buffer)

  setHeader(event, 'content-type', contentType)
  setHeader(event, 'etag', etag)
  setHeader(event, 'vary', 'Accept-Encoding')
  setHeader(event, 'cache-control', cacheControl)

  if (isFresh(event, etag)) {
    setResponseStatus(event, 304)

    return null
  }

  if (acceptsGzip(event)) {
    setHeader(event, 'content-encoding', 'gzip')

    return gzipFor(key, buffer, etag)
  }

  return buffer
}
