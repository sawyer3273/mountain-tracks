// Общие правила комментариев к треку, фото и точкам трека: и сервер, и клиент
// проверяют длину текста, считают ключ точки, показывают срок редактирования
// и раскладывают ссылки. Держим здесь, чтобы правила не разъехались.

export const COMMENT_TARGET_PHOTO = 'photo'
export const COMMENT_TARGET_POINT = 'point'
export const COMMENT_TARGET_TRACK = 'track'
export const COMMENT_TARGETS = [
  COMMENT_TARGET_PHOTO,
  COMMENT_TARGET_POINT,
  COMMENT_TARGET_TRACK
]

// Текст комментария: от 1 до 1000 символов после очистки от разметки
export const COMMENT_MAX_LENGTH = 1000
// Редактировать можно 15 минут с момента публикации, дальше только удалить
export const COMMENT_EDIT_WINDOW_MS = 15 * 60 * 1000
// Не больше 10 комментариев в минуту на пользователя
export const COMMENT_RATE_LIMIT = 10
export const COMMENT_RATE_WINDOW_MS = 60 * 1000
// Одинаковый комментарий того же автора на ту же цель в этом окне — дубль
// двойного клика, второй раз не сохраняем
export const COMMENT_DUPLICATE_WINDOW_MS = 10 * 1000
// Точка комментария хранится с точностью до 5 знаков (~1 м): по ней же
// собирается ключ точки в адресе API
export const COMMENT_POINT_PRECISION = 5
// Ближе этого расстояния новый клик по линии считается той же точкой
export const COMMENT_POINT_SNAP_M = 30
// Подпись для комментариев удалённого аккаунта
export const DELETED_USER_NAME = 'Удалённый пользователь'
// Сколько ответов показываем сразу, остальные — по «Показать ещё»
export const COMMENT_REPLIES_PAGE_SIZE = 3

export function isCommentTarget(value) {
  return COMMENT_TARGETS.includes(value)
}

// Число с фиксированным количеством знаков после запятой
function roundTo(value, digits) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

export function roundPointCoord(value) {
  return roundTo(Number(value), COMMENT_POINT_PRECISION)
}

// Ключ точки: «широта,долгота» с точностью до 5 знаков. Он же приходит в
// адресе GET /api/tracks/:id/points/:key/comments
export function commentPointKey(lat, lon) {
  return `${roundPointCoord(lat)},${roundPointCoord(lon)}`
}

export function parseCommentPointKey(key) {
  const match = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(String(key ?? '').trim())
  if (!match) return null

  const lat = Number(match[1])
  const lon = Number(match[2])

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null

  return { lat, lon }
}

// Ключ цели для закрепления: photo:<id>, point:<lat>,<lon> или track
// (у трека ключ один на весь трек — уникальность даёт пара track_id + target_key)
export function commentTargetKey({ targetType, photoId, lat, lon }) {
  if (targetType === COMMENT_TARGET_PHOTO) {
    return photoId ? `${COMMENT_TARGET_PHOTO}:${photoId}` : ''
  }

  if (targetType === COMMENT_TARGET_POINT) {
    return `${COMMENT_TARGET_POINT}:${commentPointKey(lat, lon)}`
  }

  if (targetType === COMMENT_TARGET_TRACK) return COMMENT_TARGET_TRACK

  return ''
}

// Текст комментария: только простой текст. HTML-теги и markdown-ссылки
// разметки убираем, разметку с script/style — целиком вместе с содержимым.
// Клиент выводит результат только текстовыми узлами, а адреса превращает
// в кликабельные ссылки сам (commentTextSegments)
export function sanitizeCommentText(value) {
  let text = String(value ?? '').replace(/\r\n?/g, '\n')

  // Блоки script/style не должны оставить даже содержимое
  text = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
  // Комментарии разметки
  text = text.replace(/<!--[\s\S]*?-->/g, '')
  // Остальные теги: <b>, </div>, <img onerror=...> и т. п.
  text = text.replace(/<\/?[a-z][^>]*>/gi, '')
  // Markdown-ссылка [подпись](http://...) -> «подпись (http://...)»:
  // сам адрес останется кликабельным, но уже как простой текст
  text = text.replace(
    /\[([^\]\n]{1,200})\]\(\s*(https?:\/\/[^\s)]+)\s*\)/gi,
    '$1 ($2)'
  )
  // Заголовки разметки и квадратные скобки ссылок не нужны
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '')
  // Управляющие символы, кроме перевода строки и табуляции
  text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
  // Нулевая ширина, которой можно прятать символы
  text = text.replace(/[\u200b-\u200d\ufeff]/g, '')
  // Больше двух пустых строк подряд не нужно
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')

  return text.trim()
}

// Проверка текста для формы и сервера: пустой после очистки не принимаем,
// длиннее 1000 символов — тоже
export function validateCommentText(value) {
  const text = sanitizeCommentText(value)

  if (!text) {
    return { ok: false, text, message: 'Введите текст комментария' }
  }

  if (text.length > COMMENT_MAX_LENGTH) {
    return {
      ok: false,
      text,
      message: `Комментарий не длиннее ${COMMENT_MAX_LENGTH} символов`
    }
  }

  return { ok: true, text, message: '' }
}

// Можно ли ещё редактировать комментарий: только автору и только 15 минут
export function isCommentEditable(comment, viewerId, now = Date.now()) {
  if (!comment || comment.deletedAt || !viewerId) return false
  if (comment.authorId !== viewerId) return false

  const createdAt = Date.parse(comment.createdAt)

  if (!Number.isFinite(createdAt)) return false

  return now - createdAt <= COMMENT_EDIT_WINDOW_MS
}

// Удалять может автор, владелец трека или админ
export function canDeleteComment(comment, viewer, trackOwnerId) {
  if (!comment || !viewer?.id) return false

  return (
    comment.authorId === viewer.id ||
    viewer.id === trackOwnerId ||
    viewer.isAdmin === true
  )
}

// Закреплять может только владелец трека и только корневой живой комментарий
export function canPinComment(comment, viewer, trackOwnerId) {
  if (!comment || !viewer?.id || comment.deletedAt || comment.parentId) return false

  return viewer.id === trackOwnerId
}

// «N минут назад»: для свежих — «только что», для старых — дата
export function commentTimeAgo(value, now = Date.now()) {
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return ''

  const seconds = Math.max(0, Math.floor((now - time) / 1000))

  if (seconds < 60) return 'только что'

  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')} назад`

  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} ${plural(hours, 'час', 'часа', 'часов')} назад`

  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`

  const date = new Date(time)

  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('ru-RU')
}

function plural(count, one, few, many) {
  const mod10 = count % 10
  const mod100 = count % 100

  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few

  return many
}

// Текст на сегменты «обычный текст» и «ссылка»: ссылками становятся только
// http(s), поэтому javascript: и data: в href не попадут. Хвостовая пунктуация
// в адрес не входит («Смотри https://example.com/page.» -> ссылка без точки)
export function commentTextSegments(text) {
  const source = String(text ?? '')
  const segments = []
  const pattern = /https?:\/\/[^\s<>"']+/gi
  let lastIndex = 0
  let match

  while ((match = pattern.exec(source))) {
    let end = match.index + match[0].length
    let url = match[0]

    while (/[.,!?;:)]$/.test(url)) {
      url = url.slice(0, -1)
      end -= 1
    }

    if (!/^https?:\/\/\S+$/i.test(url)) continue

    if (match.index > lastIndex) {
      segments.push({ type: 'text', text: source.slice(lastIndex, match.index) })
    }

    segments.push({ type: 'link', text: url, href: url })
    lastIndex = end
    pattern.lastIndex = end
  }

  if (lastIndex < source.length) {
    segments.push({ type: 'text', text: source.slice(lastIndex) })
  }

  return segments.length ? segments : [{ type: 'text', text: source }]
}

// Расстояние между двумя координатами в метрах (формула гаверсинусов)
const EARTH_RADIUS_M = 6371008.8

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (degrees) => (degrees * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)))
}

// Ближайшая точка на линии трека к клику: возвращает координаты точки,
// спроецированной на сегмент, и расстояние от начала трека в метрах.
// Сегменты — те же [lon, lat, ele], что пришли на карту и в профиль высоты,
// поэтому distanceM совпадает с осью X профиля
export function nearestTrackPoint(segments, lat, lon) {
  const targetLat = Number(lat)
  const targetLon = Number(lon)

  if (!Number.isFinite(targetLat) || !Number.isFinite(targetLon)) return null

  let best = null
  let distanceFromStart = 0

  for (const segment of Array.isArray(segments) ? segments : []) {
    if (!Array.isArray(segment)) continue

    let previous = null

    for (const point of segment) {
      if (!Array.isArray(point)) continue
      if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue

      const current = { lon: point[0], lat: point[1] }

      if (previous) {
        const segmentM = haversineMeters(previous.lat, previous.lon, current.lat, current.lon)
        const cosLat = Math.cos((((previous.lat + current.lat) / 2) * Math.PI) / 180) || 1
        const x1 = previous.lon * cosLat
        const y1 = previous.lat
        const x2 = current.lon * cosLat
        const y2 = current.lat
        const px = targetLon * cosLat
        const py = targetLat
        const dx = x2 - x1
        const dy = y2 - y1
        const lengthSquared = dx * dx + dy * dy
        let t = lengthSquared ? ((px - x1) * dx + (py - y1) * dy) / lengthSquared : 0

        t = Math.max(0, Math.min(1, t))

        const projLon = previous.lon + (current.lon - previous.lon) * t
        const projLat = previous.lat + (current.lat - previous.lat) * t
        const distance = haversineMeters(targetLat, targetLon, projLat, projLon)

        if (!best || distance < best.distance) {
          best = {
            distance,
            lat: projLat,
            lon: projLon,
            distanceM: distanceFromStart + segmentM * t
          }
        }

        distanceFromStart += segmentM
      }

      previous = current
    }
  }

  if (!best) return null

  return {
    lat: roundPointCoord(best.lat),
    lon: roundPointCoord(best.lon),
    distanceM: Math.round(best.distanceM * 10) / 10
  }
}

// Ближайшая существующая точка-комментарий в пределах maxM метров: новый клик
// рядом с уже обсуждаемым местом присоединяется к той же ветке, а не создаёт
// вторую точку в паре метров от первой
export function nearestCommentPoint(points, lat, lon, maxM = COMMENT_POINT_SNAP_M) {
  let best = null

  for (const point of Array.isArray(points) ? points : []) {
    const pointLat = Number(point?.lat)
    const pointLon = Number(point?.lon)

    if (!Number.isFinite(pointLat) || !Number.isFinite(pointLon)) continue

    const distance = haversineMeters(lat, lon, pointLat, pointLon)

    if (distance > maxM) continue
    if (best && distance >= best.distance) continue

    best = { ...point, distance }
  }

  return best
}