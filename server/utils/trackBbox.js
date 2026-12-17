import {
  ALL_TRACKS_MIN_ZOOM,
  BBOX_DEFAULT_LIMIT,
  BBOX_MAX_LIMIT,
  clampBbox
} from '#shared/utils/trackView'

// Разбор параметров запроса видимой области. Bbox передаётся либо одной строкой
// bbox=minLon,minLat,maxLon,maxLat, либо четырьмя параметрами minLon/minLat/maxLon/maxLat.
// Возвращаем ошибку текстом, а не бросаем исключение: обработчик сам решит статус
export function parseBboxQuery(query = {}) {
  const source = query ?? {}
  let minLon
  let minLat
  let maxLon
  let maxLat

  if (typeof source.bbox === 'string' && source.bbox.trim()) {
    const parts = source.bbox.split(',').map((part) => Number(part.trim()))

    if (parts.length !== 4 || !parts.every(Number.isFinite)) {
      return { ok: false, message: 'Некорректная область карты: нужен bbox=minLon,minLat,maxLon,maxLat' }
    }

    ;[minLon, minLat, maxLon, maxLat] = parts
  } else {
    const read = (key) => {
      const value = source[key]
      if (value === null || value === undefined || value === '') return Number.NaN
      return Number(Array.isArray(value) ? value[0] : value)
    }

    minLon = read('minLon')
    minLat = read('minLat')
    maxLon = read('maxLon')
    maxLat = read('maxLat')
  }

  if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite)) {
    return { ok: false, message: 'Укажите область карты: minLon, minLat, maxLon, maxLat' }
  }

  if (minLat < -90 || maxLat > 90 || minLon < -180 || maxLon > 180) {
    return { ok: false, message: 'Область карты выходит за допустимые координаты' }
  }

  if (!(minLon < maxLon) || !(minLat < maxLat)) {
    return { ok: false, message: 'Некорректная область карты: min должен быть меньше max' }
  }

  const zoomRaw = source.zoom ?? source.z ?? 10
  const zoom = Number(Array.isArray(zoomRaw) ? zoomRaw[0] : zoomRaw)

  if (!Number.isFinite(zoom) || zoom < 0 || zoom > 22) {
    return { ok: false, message: 'Некорректный масштаб карты' }
  }

  const limitRaw = source.limit
  let limit = BBOX_DEFAULT_LIMIT

  if (limitRaw !== null && limitRaw !== undefined && limitRaw !== '') {
    const value = Number(Array.isArray(limitRaw) ? limitRaw[0] : limitRaw)

    if (!Number.isFinite(value) || value < 1) {
      return { ok: false, message: 'Некорректный лимит треков' }
    }

    limit = Math.min(Math.trunc(value), BBOX_MAX_LIMIT)
  }

  const bbox = clampBbox({ minLon, minLat, maxLon, maxLat })

  if (!bbox) return { ok: false, message: 'Некорректная область карты' }

  return {
    ok: true,
    bbox,
    zoom,
    limit,
    minZoom: ALL_TRACKS_MIN_ZOOM
  }
}
