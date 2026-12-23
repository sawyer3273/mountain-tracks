import { getCurrentInstance, onBeforeUnmount, ref } from 'vue'
import {
  ALL_TRACKS_MIN_ZOOM,
  BBOX_DEFAULT_LIMIT,
  LOD_HIGH,
  LOD_MID,
  LOD_LOW,
  VIEW_BBOX_DEBOUNCE_MS,
  VIEW_CACHE_TTL_MS,
  VIEW_RESPONSE_CACHE_LIMIT,
  clampBbox,
  createTrackStore,
  padBbox,
  resolveMinZoom,
  viewRequestKey
} from '../../shared/utils/trackView.js'
import { normalizeDifficultyTrackFields } from '../../shared/utils/trackDifficulty.js'
import { normalizeSummits } from '../../shared/utils/summits.js'

// Треки всех пользователей в видимой области карты: запрос по bbox с запасом по
// краям, пауза при движении карты, отмена устаревших запросов и два кэша —
// ответов (ключ = область + масштаб) и самих треков по id (LRU).

const KNOWN_LODS = new Set([LOD_LOW, LOD_MID, LOD_HIGH])

export function isAbortError(error) {
  return (
    error?.name === 'AbortError' ||
    error?.name === 'CanceledError' ||
    error?.code === 'ABORT_ERR' ||
    error?.code === 'ERR_CANCELED' ||
    error?.cause?.name === 'AbortError'
  )
}

function messageFromError(error, fallback) {
  const message = error?.data?.message ?? error?.message

  return typeof message === 'string' && message && !isAbortError(error) ? message : fallback
}

function numberOrZero(value) {
  const number = Number(value)

  return Number.isFinite(number) ? number : 0
}

// Линия [lon, lat] с проверкой координат: битые точки не должны ломать карту
function normalizeLine(value) {
  if (!Array.isArray(value)) return []

  return value
    .filter(
      (point) =>
        Array.isArray(point) &&
        Number.isFinite(Number(point[0])) &&
        Number.isFinite(Number(point[1]))
    )
    .map((point) => [Number(point[0]), Number(point[1])])
}

function normalizeBbox(value, lines) {
  if (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(
      (corner) =>
        Array.isArray(corner) &&
        Number.isFinite(Number(corner[0])) &&
        Number.isFinite(Number(corner[1]))
    )
  ) {
    return value.map((corner) => [Number(corner[0]), Number(corner[1])])
  }

  let minLon = Infinity
  let minLat = Infinity
  let maxLon = -Infinity
  let maxLat = -Infinity

  for (const line of lines) {
    for (const [lon, lat] of line) {
      if (lon < minLon) minLon = lon
      if (lon > maxLon) maxLon = lon
      if (lat < minLat) minLat = lat
      if (lat > maxLat) maxLat = lat
    }
  }

  return Number.isFinite(minLon) ? [[minLon, minLat], [maxLon, maxLat]] : null
}

// Фото видимого трека: на карту попадают только снимки с координатами. Поля
// приводим к тому же виду, что отдаёт /api/photos, — маркеры и попапы на карте
// работают с одной формой, откуда бы фото ни пришло
export function normalizeViewPhoto(value) {
  if (value === null || typeof value !== 'object') return null

  const id = typeof value.id === 'string' && value.id ? value.id : ''
  if (!id) return null

  const lat = Number(value.lat)
  const lng = Number(value.lng)
  const hasPoint =
    value.lat !== null && value.lat !== undefined && value.lng !== null && value.lng !== undefined

  if (!hasPoint || !Number.isFinite(lat) || !Number.isFinite(lng)) return null

  const text = (item) => (typeof item === 'string' && item ? item : null)

  return {
    id,
    lat,
    lng,
    trackId: text(value.trackId),
    groupId: text(value.groupId),
    caption: text(value.caption),
    takenAt: text(value.takenAt),
    createdAt: text(value.createdAt),
    positionSource: text(value.positionSource) ?? 'none',
    thumbUrl: text(value.thumbUrl) ?? `/api/photos/${encodeURIComponent(id)}/thumb`,
    photoUrl: text(value.photoUrl) ?? `/api/photos/${encodeURIComponent(id)}/large`
  }
}

export function normalizeViewPhotos(payload) {
  const list = Array.isArray(payload?.photos) ? payload.photos : []

  return list.map(normalizeViewPhoto).filter(Boolean)
}

// Ответ /api/tracks/bbox → треки в том же виде, что и у обычной карты:
// segments — линии [lon, lat], плюс владелец и bbox для наведения и клика
export function normalizeViewPayload(payload) {
  const list = Array.isArray(payload?.tracks) ? payload.tracks : []
  const tracks = []

  for (const value of list) {
    if (value === null || typeof value !== 'object') continue

    const id = typeof value.id === 'string' && value.id ? value.id : ''
    const name = typeof value.name === 'string' && value.name ? value.name : 'Без названия'
    if (!id) continue

    const rawLines = Array.isArray(value.lines)
      ? value.lines
      : Array.isArray(value.coords)
        ? value.coords
        : Array.isArray(value.segments)
          ? value.segments
          : []
    const lines = rawLines.map(normalizeLine).filter((line) => line.length > 1)

    if (!lines.length) continue

    const ownerId =
      typeof value.ownerId === 'string' && value.ownerId
        ? value.ownerId
        : value.ownerId !== null && value.ownerId !== undefined
          ? String(value.ownerId)
          : null
    const ownerName =
      typeof value.ownerName === 'string' && value.ownerName
        ? value.ownerName
        : typeof value.ownerLogin === 'string' && value.ownerLogin
          ? value.ownerLogin
          : typeof value.username === 'string' && value.username
            ? value.username
            : ''

    const item = {
      id,
      name,
      ownerId,
      ownerName,
      startedAt: typeof value.startedAt === 'string' ? value.startedAt : null,
      distanceKm: numberOrZero(value.distanceKm),
      ascentM: numberOrZero(value.ascentM),
      movingTimeMin: Number.isFinite(Number(value.movingTimeMin))
        ? Number(value.movingTimeMin)
        : null,
      kcal: Number.isFinite(Number(value.kcal)) ? Number(value.kcal) : null,
      kcalActive: Number.isFinite(Number(value.kcalActive)) ? Number(value.kcalActive) : null,
      timeEstimated: value.timeEstimated === true,
      lines,
      segments: lines,
      bbox: normalizeBbox(value.bbox, lines)
    }

    // Добавочные поля владельца и сложности — только когда сервер их прислал,
    // чтобы не менять форму старых ответов и тестов
    if (
      'difficultyStatus' in value ||
      'difficultyLevel' in value ||
      'difficultyScore' in value ||
      'difficultyUpdatedAt' in value
    ) {
      Object.assign(
        item,
        normalizeDifficultyTrackFields({
          ...value,
          distanceKm: item.distanceKm,
          ascentM: item.ascentM
        }),
        { difficultyBreakdown: value.difficultyBreakdown ?? null }
      )
    }
    // Вершины рядом с треками видимой области: поле добавляем, только когда оно
    // есть в ответе, — форма старых ответов и тестов не меняется
    if (Array.isArray(value.summits)) item.summits = normalizeSummits(value.summits)
    if (typeof value.slug === 'string' && value.slug) item.slug = value.slug
    if (typeof value.ownerUsername === 'string' && value.ownerUsername) {
      item.ownerUsername = value.ownerUsername
    }
    if (value.ownerProfileHidden === true) item.ownerProfileHidden = true

    tracks.push(item)
  }

  const total = Number.isFinite(Number(payload?.total)) ? Number(payload.total) : tracks.length

  return {
    tracks,
    photos: normalizeViewPhotos(payload),
    total,
    lod: KNOWN_LODS.has(payload?.lod) ? payload.lod : LOD_HIGH,
    limit: Number.isFinite(Number(payload?.limit)) ? Number(payload.limit) : tracks.length,
    truncated: payload?.truncated === true || total > tracks.length
  }
}

// URL запроса по видимой области: bbox строкой minLon,minLat,maxLon,maxLat
export function bboxRequestUrl(bbox, zoom, limit = BBOX_DEFAULT_LIMIT) {
  const area = clampBbox(bbox)
  if (!area) return ''

  const params = new URLSearchParams({
    bbox: [area.minLon, area.minLat, area.maxLon, area.maxLat].join(','),
    zoom: String(Number.isFinite(Number(zoom)) ? Number(zoom) : 10),
    limit: String(limit)
  })

  return `/api/tracks/bbox?${params.toString()}`
}

export function useTracksInView({
  limit = BBOX_DEFAULT_LIMIT,
  minZoom = ALL_TRACKS_MIN_ZOOM,
  debounceMs = VIEW_BBOX_DEBOUNCE_MS,
  cacheTtlMs = VIEW_CACHE_TTL_MS,
  cacheLimit = VIEW_RESPONSE_CACHE_LIMIT,
  trackCacheLimit,
  fetchImpl = null,
  now = () => Date.now()
} = {}) {
  const tracks = ref([])
  // Фото видимых треков: приходят в том же ответе bbox
  const photos = ref([])
  const total = ref(0)
  const truncated = ref(false)
  const lod = ref(LOD_HIGH)
  const isLoading = ref(false)
  const errorMessage = ref('')
  // Карта слишком мелкая: сервер не запрашивается, показываем подсказку
  const zoomTooLow = ref(false)
  const isActive = ref(false)

  const minAllowedZoom = resolveMinZoom(minZoom)
  const store = createTrackStore(trackCacheLimit)
  const responseCache = new Map()
  let controller = null
  let timer = null
  let requestId = 0
  let currentKey = ''
  let lastView = null

  function readCache(key) {
    const entry = responseCache.get(key)
    if (!entry) return null

    if (now() - entry.at >= cacheTtlMs) {
      responseCache.delete(key)

      return null
    }

    // Освежаем запись: давно не нужные ответы вытесняются первыми
    responseCache.delete(key)
    responseCache.set(key, entry)

    return entry.payload
  }

  function writeCache(key, payload) {
    responseCache.delete(key)
    responseCache.set(key, { at: now(), payload })

    while (responseCache.size > Math.max(1, cacheLimit)) {
      responseCache.delete(responseCache.keys().next().value)
    }
  }

  function applyPayload(payload) {
    const normalized = normalizeViewPayload(payload)

    store.setMany(normalized.tracks)
    tracks.value = normalized.tracks.map((track) => store.get(track.id) ?? track)
    photos.value = normalized.photos
    total.value = normalized.total
    truncated.value = normalized.truncated
    lod.value = normalized.lod
  }

  function cancelPending() {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }

    if (controller) {
      controller.abort()
      controller = null
    }

    requestId += 1
    isLoading.value = false
  }

  function clearTracks() {
    tracks.value = []
    photos.value = []
    total.value = 0
    truncated.value = false
  }

  async function load(view, { force = false } = {}) {
    if (!view) return null

    lastView = { bbox: view.bbox ?? view, zoom: Number(view.zoom) }
    const zoom = lastView.zoom

    if (timer) {
      clearTimeout(timer)
      timer = null
    }

    if (!Number.isFinite(zoom) || zoom < minAllowedZoom) {
      cancelPending()
      currentKey = ''
      clearTracks()
      errorMessage.value = ''
      zoomTooLow.value = true

      return null
    }

    zoomTooLow.value = false
    const padded = padBbox(lastView.bbox)

    if (!padded) {
      cancelPending()
      currentKey = ''
      clearTracks()
      errorMessage.value = 'Не удалось определить видимую область карты'

      return null
    }

    const key = viewRequestKey(padded, zoom, limit)

    if (!force) {
      const cached = readCache(key)

      if (cached) {
        cancelPending()
        currentKey = key
        errorMessage.value = ''
        applyPayload(cached)

        return cached
      }
    }

    cancelPending()
    const id = requestId
    currentKey = key
    controller = new AbortController()
    isLoading.value = true
    errorMessage.value = ''

    try {
      const url = bboxRequestUrl(padded, zoom, limit)
      const payload = fetchImpl
        ? await fetchImpl(url, { signal: controller.signal })
        : await $fetch(url, { signal: controller.signal })

      // Пока шёл запрос, карта уехала дальше или запросили другой масштаб
      if (id !== requestId) return null

      applyPayload(payload)
      writeCache(key, payload)

      return payload
    } catch (error) {
      if (id !== requestId || isAbortError(error)) return null

      clearTracks()
      errorMessage.value = messageFromError(error, 'Не удалось загрузить треки на карте')

      return null
    } finally {
      if (id === requestId) {
        isLoading.value = false
        controller = null
      }
    }
  }

  // Движение карты: запрос уходит не сразу, а после короткой паузы
  function schedule(view, options = {}) {
    if (timer) clearTimeout(timer)
    lastView = view ? { bbox: view.bbox ?? view, zoom: Number(view.zoom) } : lastView

    timer = setTimeout(() => {
      timer = null
      load(lastView, options)
    }, Math.max(0, debounceMs))
  }

  function retry() {
    return lastView ? load(lastView, { force: true }) : null
  }

  function reload() {
    return lastView ? load(lastView, { force: true }) : null
  }

  function activate(view) {
    isActive.value = true

    return view ? load(view) : null
  }

  function deactivate() {
    isActive.value = false
    cancelPending()
    currentKey = ''
    lastView = null
    errorMessage.value = ''
    zoomTooLow.value = false
    clearTracks()
  }

  function cachedTrack(id) {
    return store.get(id)
  }

  if (getCurrentInstance()) onBeforeUnmount(cancelPending)

  return {
    tracks,
    photos,
    total,
    truncated,
    lod,
    isLoading,
    errorMessage,
    zoomTooLow,
    isActive,
    minZoom: minAllowedZoom,
    load,
    schedule,
    retry,
    reload,
    activate,
    deactivate,
    cancelPending,
    cachedTrack,
    currentKey: () => currentKey
  }
}
