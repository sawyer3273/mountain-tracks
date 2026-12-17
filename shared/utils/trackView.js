// Общие правила карты «все треки»: и сервер, и клиент одинаково выбирают уровень
// детализации по масштабу, расширяют видимую область и считают цвет автора.
// Держим здесь, чтобы серверная и клиентская логика не разошлись.

// Масштаб, ниже которого треки всех пользователей не запрашиваются: на обзорном
// масштабе их слишком много, поэтому клиент показывает подсказку «приблизьте карту»
export const ALL_TRACKS_MIN_ZOOM = 9

// Уровни детализации геометрии по масштабу карты
export const LOD_LOW = 'low'
export const LOD_MID = 'mid'
export const LOD_HIGH = 'high'

export const LOD_LOW_MAX_ZOOM = 7
export const LOD_MID_MAX_ZOOM = 11

// Во сколько раз расширяем видимую область при запросе: небольшой запас по краям,
// чтобы при панорамировании линии уже были нарисованы
export const VIEW_BBOX_PADDING = 0.25

// Пауза перед запросом при движении карты
export const VIEW_BBOX_DEBOUNCE_MS = 350

// Сколько треков держим в клиентском LRU-кэше
export const TRACK_CACHE_LIMIT = 500
export const VIEW_RESPONSE_CACHE_LIMIT = 32
export const VIEW_CACHE_TTL_MS = 30_000

// Лимиты API видимой области
export const BBOX_DEFAULT_LIMIT = 200
export const BBOX_MAX_LIMIT = 500
// Сколько фото видимых треков отдаём вместе с треками: маркеры с превью — тяжёлые,
// поэтому общий план ограничен и в 2D, и в 3D
export const BBOX_PHOTOS_LIMIT = 300

// Уровень детализации по масштабу: чем ближе карта, тем подробнее линия
export function lodForZoom(zoom) {
  const value = Number(zoom)

  if (!Number.isFinite(value) || value <= LOD_LOW_MAX_ZOOM) return LOD_LOW
  if (value <= LOD_MID_MAX_ZOOM) return LOD_MID

  return LOD_HIGH
}

// Масштаб из настроек или запроса: число в допустимых пределах или значение
// по умолчанию. Некорректное значение не должно ломать карту
export function resolveMinZoom(value, fallback = ALL_TRACKS_MIN_ZOOM) {
  if (value === null || value === undefined || value === '') return fallback

  const number = Number(value)

  return Number.isFinite(number) ? Math.min(Math.max(number, 0), 22) : fallback
}

// Границы объекта не выходят за допустимые широты и долготы
export function clampBbox(bbox) {
  if (!bbox) return null

  const minLat = Math.min(Math.max(Number(bbox.minLat), -90), 90)
  const maxLat = Math.min(Math.max(Number(bbox.maxLat), -90), 90)
  const minLon = Math.min(Math.max(Number(bbox.minLon), -180), 180)
  const maxLon = Math.min(Math.max(Number(bbox.maxLon), -180), 180)

  if (![minLat, maxLat, minLon, maxLon].every(Number.isFinite)) return null

  return { minLon, minLat, maxLon, maxLat }
}

// Объект bbox из массива [[minLon, minLat], [maxLon, maxLat]] или null
export function bboxToObject(value) {
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    !value.every(
      (corner) =>
        Array.isArray(corner) &&
        Number.isFinite(Number(corner[0])) &&
        Number.isFinite(Number(corner[1]))
    )
  ) {
    return null
  }

  const minLon = Number(value[0][0])
  const minLat = Number(value[0][1])
  const maxLon = Number(value[1][0])
  const maxLat = Number(value[1][1])

  if (minLon > maxLon || minLat > maxLat) return null

  return clampBbox({ minLon, minLat, maxLon, maxLat })
}

// Расширение видимой области с запасом по краям. Долгота и широта расширяются
// на долю своего размера, но не выходят за пределы мира
export function padBbox(bbox, ratio = VIEW_BBOX_PADDING) {
  const base = clampBbox(bbox)
  if (!base) return null

  const lonPad = (base.maxLon - base.minLon) * ratio
  const latPad = (base.maxLat - base.minLat) * ratio

  return clampBbox({
    minLon: base.minLon - lonPad,
    minLat: base.minLat - latPad,
    maxLon: base.maxLon + lonPad,
    maxLat: base.maxLat + latPad
  })
}

// Границы Leaflet: [[south, west], [north, east]] -> объект bbox
export function bboxFromLeafletBounds(bounds) {
  if (
    !Array.isArray(bounds) ||
    bounds.length !== 2 ||
    !Array.isArray(bounds[0]) ||
    !Array.isArray(bounds[1])
  ) {
    return null
  }

  return clampBbox({
    minLat: Number(bounds[0][0]),
    minLon: Number(bounds[0][1]),
    maxLat: Number(bounds[1][0]),
    maxLon: Number(bounds[1][1])
  })
}

// Границы MapLibre: есть getWest/getSouth/getEast/getNorth или lng/lat-углы
export function bboxFromMaplibreBounds(bounds) {
  if (!bounds) return null

  const west = typeof bounds.getWest === 'function' ? bounds.getWest() : bounds._sw?.lng
  const south = typeof bounds.getSouth === 'function' ? bounds.getSouth() : bounds._sw?.lat
  const east = typeof bounds.getEast === 'function' ? bounds.getEast() : bounds._ne?.lng
  const north = typeof bounds.getNorth === 'function' ? bounds.getNorth() : bounds._ne?.lat

  return clampBbox({ minLon: west, minLat: south, maxLon: east, maxLat: north })
}

// Ключ кэша ответов: округляем координаты, чтобы мелкое дрожание карты не плодило
// новые записи, а масштаб определяет уровень детализации
export function viewRequestKey(bbox, zoom, limit = BBOX_DEFAULT_LIMIT) {
  if (!bbox) return ''

  const round = (value) => Math.round(value * 1000) / 1000

  return [
    lodForZoom(zoom),
    round(bbox.minLon),
    round(bbox.minLat),
    round(bbox.maxLon),
    round(bbox.maxLat),
    Math.trunc(Number(limit)) || BBOX_DEFAULT_LIMIT
  ].join('|')
}

// LRU-хранилище треков по id: один и тот же трек из разных ответов хранится
// один раз, а давно не использованные записи вытесняются
export function createTrackStore(limit = TRACK_CACHE_LIMIT) {
  const byId = new Map()
  const max = Math.max(1, Math.trunc(Number(limit)) || TRACK_CACHE_LIMIT)

  function touch(id) {
    if (!byId.has(id)) return null

    const value = byId.get(id)
    byId.delete(id)
    byId.set(id, value)

    return value
  }

  function set(track) {
    const id = track?.id
    if (!id) return

    if (byId.has(id)) byId.delete(id)
    byId.set(id, track)

    while (byId.size > max) {
      const oldest = byId.keys().next().value
      byId.delete(oldest)
    }
  }

  function setMany(tracks) {
    if (!Array.isArray(tracks)) return

    for (const track of tracks) set(track)
  }

  function get(id) {
    return touch(id)
  }

  function has(id) {
    return byId.has(id)
  }

  function clear() {
    byId.clear()
  }

  return {
    get,
    set,
    setMany,
    has,
    clear,
    get size() {
      return byId.size
    }
  }
}

// Детерминированный цвет автора: один и тот же пользователь всегда одного цвета
// в 2D и 3D, поэтому треки разных людей различаются на общем плане
const authorColorCache = new Map()

export function authorColor(ownerId) {
  const key = String(ownerId ?? '')

  if (authorColorCache.has(key)) return authorColorCache.get(key)

  let hash = 2166136261

  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }

  const hue = (hash >>> 0) % 360
  const color = `hsl(${hue} 68% 42%)`

  authorColorCache.set(key, color)

  return color
}

// Цвет трека по владельцу: если владелец не пришёл (старые данные), цвет нейтральный
export function trackColor(track) {
  return track?.ownerId ? authorColor(track.ownerId) : '#2b6cb0'
}

// Подпись трека на карте: название, а в обзоре всех треков после названия в скобках
// стоит имя автора — по плашке сразу видно, чья линия. Пустое название заменяем
// на «Без названия», чтобы подпись не была пустой
export function trackLabelText(track, { withOwner = false } = {}) {
  const name = String(track?.name ?? '').trim() || 'Без названия'
  const owner = withOwner ? String(track?.ownerName ?? '').trim() : ''

  return owner ? `${name} (${owner})` : name
}
