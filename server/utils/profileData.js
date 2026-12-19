import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm'
import { resolveCoverPhotoId } from '#shared/utils/trackCover'
import {
  applyTrackListFilters,
  normalizeDifficultyTrackFields,
  sortTracksByDifficulty
} from '#shared/utils/trackDifficulty'
import { trackDateMsOf, trackDateOf, trackYearOf } from '#shared/utils/trackDate'
import { TRACK_PUBLIC, normalizeTrackVisibility } from '#shared/utils/trackVisibility'
import { db, photos, trackParticipants, tracks, users } from './db'
import { parseGpxTrack } from './gpxPoints'
import { explainDifficulty } from './trackDifficulty'
import { buildTrackGeometry } from './trackOverview'
import { isValidBbox, isValidOverviewCoords } from './trackOverview'
import { publicUserProfileFields } from './profilePublic'

export const PROFILE_CACHE_TTL_MS = 5 * 60 * 1000
export const PROFILE_TRACKS_PAGE_SIZE = 12
export const PROFILE_PHOTOS_PAGE_SIZE = 14

// География пока под флагом: в базе нет справочника регионов. Когда появится
// справочник или обратный геокодер, здесь включим флаг и группировку координат.
export const PROFILE_GEOGRAPHY_AVAILABLE = false

const cacheStore = new Map()

function cached(key, compute) {
  const now = Date.now()
  const hit = cacheStore.get(key)
  if (hit && hit.expiresAt > now) return hit.value

  const value = compute()
  cacheStore.set(key, { value, expiresAt: now + PROFILE_CACHE_TTL_MS })
  if (cacheStore.size > 200) cacheStore.delete(cacheStore.keys().next().value)

  return value
}

export function clearProfileCache() {
  cacheStore.clear()
}

const LIST_COLUMNS = {
  id: tracks.id,
  ownerId: tracks.userId,
  name: tracks.name,
  slug: tracks.slug,
  startedAt: tracks.startedAt,
  createdAt: tracks.createdAt,
  updatedAt: tracks.updatedAt,
  distanceKm: tracks.distanceKm,
  ascentM: tracks.ascentM,
  difficultyStatus: tracks.difficultyStatus,
  difficultyScore: tracks.difficultyScore,
  difficultyLevel: tracks.difficultyLevel,
  maxElevationM: tracks.maxElevationM,
  minElevationM: tracks.minElevationM,
  avgSlopePct: tracks.avgSlopePct,
  maxSlopePct: tracks.maxSlopePct,
  steepSharePct: tracks.steepSharePct,
  steepShare35Pct: tracks.steepShare35Pct,
  steepDescentSharePct: tracks.steepDescentSharePct,
  estimatedTimeH: tracks.estimatedTimeH,
  difficultyVersion: tracks.difficultyVersion,
  difficultyUpdatedAt: tracks.difficultyUpdatedAt,
  movingTimeMin: tracks.movingTimeMin,
  visibility: tracks.visibility,
  // Выбранная владельцем обложка: если фото больше не в треке, ниже возьмём первое
  coverPhotoId: tracks.coverPhotoId,
  gpxPath: tracks.gpxPath
}

function chunks(list, size = 350) {
  const result = []
  for (let index = 0; index < list.length; index += size) result.push(list.slice(index, index + size))
  return result
}

function photoStatsForTracks(trackRows) {
  const stats = new Map()
  const preferred = new Map(trackRows.map((row) => [row.id, row.coverPhotoId ?? null]))
  const byTrack = new Map()

  for (const part of chunks([...new Set(trackRows.map((row) => row.id))])) {
    if (!part.length) continue
    const rows = db
      .select({
        id: photos.id,
        trackId: photos.trackId,
        lat: photos.lat,
        lng: photos.lng,
        takenAt: photos.takenAt,
        createdAt: photos.createdAt
      })
      .from(photos)
      .where(inArray(photos.trackId, part))
      .orderBy(desc(photos.takenAt), desc(photos.createdAt), photos.id)
      .all()

    for (const row of rows) {
      if (!row.trackId) continue
      let list = byTrack.get(row.trackId)
      if (!list) {
        list = []
        byTrack.set(row.trackId, list)
      }
      list.push(row)
    }
  }

  for (const [trackId, list] of byTrack) {
    let geotagged = 0
    for (const row of list) {
      if (row.lat !== null && row.lng !== null) geotagged += 1
    }

    stats.set(trackId, {
      count: list.length,
      coverPhotoId: resolveCoverPhotoId(list, preferred.get(trackId)),
      geotagged
    })
  }

  return stats
}

function decorateTrack(row, participation, owner, stats) {
  const stat = stats?.get(row.id)
  const difficulty = normalizeDifficultyTrackFields(row)
  if (difficulty.difficultyStatus === 'ok') {
    difficulty.difficultyBreakdown = explainDifficulty({
      distanceKm: Number(row.distanceKm) || 0,
      ascentM: Number(row.ascentM) || 0,
      maxElevationM: difficulty.maxElevationM,
      steepSharePct: difficulty.steepSharePct,
      steepDescentSharePct: difficulty.steepDescentSharePct
    })
  }

  return {
    id: row.id,
    name: row.name,
    slug: row.slug ?? null,
    startedAt: row.startedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    distanceKm: Number(row.distanceKm) || 0,
    ascentM: Number(row.ascentM) || 0,
    ...difficulty,
    visibility: normalizeTrackVisibility(row.visibility),
    participation,
    ownerId: row.ownerId,
    owner: owner ? publicUserProfileFields(owner) : null,
    photoCount: stat?.count ?? 0,
    photoGeotagged: stat?.geotagged ?? 0,
    coverPhotoId: stat?.coverPhotoId ?? null,
    gpxPath: row.gpxPath,
    sortDateMs: trackDateMsOf(row),
    year: trackYearOf(row)
  }
}

function loadBaseTracks(target) {
  // Список и состав треков читаем свежими: подтверждение участия или смена
  // приватности должны быть видны сразу, а не через минуты кэша
  const ownRows = db
    .select(LIST_COLUMNS)
    .from(tracks)
    .where(eq(tracks.userId, target.id))
    .all()

  const participations = db
    .select({ trackId: trackParticipants.trackId, status: trackParticipants.status })
    .from(trackParticipants)
    .where(
      and(
        eq(trackParticipants.userId, target.id),
        ne(trackParticipants.status, 'rejected')
      )
    )
    .all()

  const ownIds = new Set(ownRows.map((row) => row.id))
  const parts = participations.filter((part) => !ownIds.has(part.trackId))
  const sharedRows = []

  for (const part of chunks(parts.map((part) => part.trackId))) {
    if (!part.length) continue
    sharedRows.push(
      ...db.select(LIST_COLUMNS).from(tracks).where(inArray(tracks.id, part)).all()
    )
  }

  const statuses = new Map(parts.map((part) => [part.trackId, part.status]))
  const ownerIds = [...new Set(sharedRows.map((row) => row.ownerId))]
  const ownerRows = []
  for (const part of chunks(ownerIds)) {
    if (!part.length) continue
    ownerRows.push(...db.select().from(users).where(inArray(users.id, part)).all())
  }
  const owners = new Map(ownerRows.map((row) => [row.id, row]))
  const stats = photoStatsForTracks([...ownRows, ...sharedRows])

  const own = ownRows.map((row) => decorateTrack(row, 'owner', target, stats))
  const shared = sharedRows.map((row) => ({
    ...decorateTrack(row, 'participant', owners.get(row.ownerId) ?? null, stats),
    participationStatus: statuses.get(row.id)
  }))

  return { own, shared }
}

// Публичные треки профиля: свои public + подтверждённое участие в чужих public.
export function publicTracksOf(target) {
  const { own, shared } = loadBaseTracks(target)

  return [
    ...own.filter((track) => track.visibility === TRACK_PUBLIC),
    ...shared.filter(
      (track) => track.participationStatus === 'approved' && track.visibility === TRACK_PUBLIC
    )
  ]
}

export function ownerHiddenTracks(target) {
  const { own, shared } = loadBaseTracks(target)

  return {
    privateTracks: own.filter((track) => track.visibility !== TRACK_PUBLIC),
    pendingTracks: shared.filter((track) => track.participationStatus === 'pending')
  }
}

export function publicTrackCard(track) {
  const ownerHidden = Boolean(track.owner?.profileHidden)
  const isParticipant = track.participation === 'participant'

  return {
    id: track.id,
    slug: track.slug,
    name: track.name,
    startedAt: track.startedAt,
    createdAt: track.createdAt,
    distanceKm: track.distanceKm,
    ascentM: track.ascentM,
    ...normalizeDifficultyTrackFields(track),
    difficultyBreakdown: track.difficultyBreakdown ?? null,
    photoCount: track.photoCount,
    coverThumbUrl: track.coverPhotoId ? `/api/photos/${track.coverPhotoId}/thumb` : null,
    participation: track.participation,
    togetherWith: isParticipant && track.owner
      ? {
          name: track.owner.name,
          username: ownerHidden ? null : track.owner.username,
          hidden: ownerHidden
        }
      : null
  }
}

function encodeCursor(offset) {
  return Buffer.from(`o:${Math.max(0, offset)}`, 'utf8').toString('base64url')
}

function decodeCursor(cursor) {
  if (!cursor || typeof cursor !== 'string') return 0
  try {
    const match = /^o:(\d+)$/.exec(Buffer.from(cursor, 'base64url').toString('utf8'))
    return match ? Math.max(0, Number(match[1])) : 0
  } catch {
    return 0
  }
}

export function profileTrackYears(target) {
  return [...new Set(publicTracksOf(target).map((track) => track.year).filter((year) => year !== null))]
    .sort((a, b) => b - a)
}

export function parseYearFilter(value) {
  const text = String(value ?? '').trim()
  if (!text || text === 'all') return null
  const year = Number(text)
  return Number.isInteger(year) && year >= 2000 && year <= 2200 ? year : null
}

export function filterTracksByYear(list, year) {
  if (!year) return list
  return list.filter((track) => track.year === year)
}

export function listProfileTracks(
  target,
  { year, sort = 'date', cursor, includeHidden = false, filters = {} } = {}
) {
  const all = publicTracksOf(target)
  const byYear = filterTracksByYear(all, year)
  // Фильтры сложности/диапазонов применяем до пагинации и сортировки
  const filtered = applyTrackListFilters(byYear, { ...filters, sort: 'date' })
  const sortMode =
    sort === 'length' || sort === 'difficulty_asc' || sort === 'difficulty_desc'
      ? sort
      : 'date'
  const sorted =
    sortMode === 'difficulty_asc' || sortMode === 'difficulty_desc'
      ? sortTracksByDifficulty(filtered, sortMode === 'difficulty_desc' ? 'desc' : 'asc')
      : [...filtered].sort((a, b) => {
          if (sortMode === 'length') {
            const diff = b.distanceKm - a.distanceKm
            if (diff) return diff
          }
          const dateDiff = b.sortDateMs - a.sortDateMs
          if (dateDiff) return dateDiff
          return String(b.createdAt).localeCompare(String(a.createdAt))
        })
  const offset = decodeCursor(cursor)
  const limit = PROFILE_TRACKS_PAGE_SIZE
  const page = sorted.slice(offset, offset + limit)
  const nextOffset = offset + page.length

  const result = {
    tracks: page.map(publicTrackCard),
    total: sorted.length,
    sort: sortMode,
    year: year ? String(year) : 'all',
    years: profileTrackYears(target),
    nextCursor: nextOffset < sorted.length ? encodeCursor(nextOffset) : null
  }

  if (!offset && includeHidden) {
    const hidden = ownerHiddenTracks(target)
    result.pendingTracks = hidden.pendingTracks.map((track) => ({
      ...publicTrackCard(track),
      status: 'pending'
    }))
    result.privateTracks = hidden.privateTracks.map((track) => ({
      ...publicTrackCard(track),
      status: 'private'
    }))
  }

  return result
}

function readGeometry(row) {
  const coords = (() => {
    try {
      return JSON.parse(row.simplifiedCoords || 'null')
    } catch {
      return null
    }
  })()
  const bbox = (() => {
    try {
      return JSON.parse(row.bbox || 'null')
    } catch {
      return null
    }
  })()

  return {
    coords: isValidOverviewCoords(coords) ? coords : null,
    bbox: isValidBbox(bbox) ? bbox : null
  }
}

async function buildGeometryFromGpx(row) {
  // Старые треки могли не иметь упрощённой линии — строим по GPX на лету
  if (!row.gpxPath) return null
  try {
    const file = resolve(process.cwd(), row.gpxPath)
    const gpx = await readFile(file, 'utf8')
    const built = buildTrackGeometry(gpx)
    return {
      coords: built.coords,
      bbox: built.bbox
    }
  } catch {
    return null
  }
}

export async function profileMapTracks(target) {
  const tracksList = publicTracksOf(target)
  // Ключ кэша учитывает состав и версии треков: новый трек или смена
  // приватности сразу дают новую карту, а повторный заход не читает БД пачками
  const fingerprint = tracksList
    .map((track) => `${track.id}:${track.slug || ''}:${track.name}:${track.updatedAt || ''}`)
    .join('|')
  const key = `profile:map:${target.id}:${fingerprint}`
  const cachedMap = cacheStore.get(key)
  if (cachedMap && cachedMap.expiresAt > Date.now()) return cachedMap.value

  const trackIds = tracksList.map((track) => track.id)
  const rows = []
  for (const part of chunks(trackIds)) {
    if (!part.length) continue
    rows.push(
      ...db
        .select({
          id: tracks.id,
          simplifiedCoords: tracks.simplifiedCoords,
          bbox: tracks.bbox,
          gpxPath: tracks.gpxPath
        })
        .from(tracks)
        .where(inArray(tracks.id, part))
        .all()
    )
  }
  const rowsById = new Map(rows.map((row) => [row.id, row]))
  const items = []

  for (const track of tracksList) {
    const row = rowsById.get(track.id)
    if (!row) continue

    const stored = readGeometry(row)
    const geometry = stored.coords?.length ? stored : await buildGeometryFromGpx(row)
    if (!geometry?.coords?.length) continue

    items.push({
      id: track.id,
      slug: track.slug,
      name: track.name,
      startedAt: track.startedAt,
      distanceKm: track.distanceKm,
      coords: geometry.coords,
      bbox: geometry.bbox
    })
  }

  const value = { tracks: items }
  cacheStore.set(key, {
    value,
    expiresAt: Date.now() + PROFILE_CACHE_TTL_MS
  })
  if (cacheStore.size > 200) cacheStore.delete(cacheStore.keys().next().value)

  return value
}

function utcDateKey(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null

  return date.toISOString().slice(0, 10)
}

function startDateMs(track) {
  const date = trackDateOf(track)
  return date ? Date.parse(date.iso) : null
}

export function profileOldestHikeAt(target) {
  let oldest = null

  for (const track of publicTracksOf(target)) {
    const ms = startDateMs(track)
    if (ms !== null && (oldest === null || ms < oldest)) oldest = ms
  }

  return oldest === null ? null : new Date(oldest).toISOString()
}

const MONTH_NAMES = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'
]

function monthKey(ms) {
  const date = new Date(ms)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

const elevationCache = new Map()

async function highestPointOfTrack(track) {
  const cacheKey = `${track.id}:${track.updatedAt || ''}`
  if (elevationCache.has(cacheKey)) return elevationCache.get(cacheKey)

  let result = null

  try {
    const file = resolve(process.cwd(), track.gpxPath)
    const gpx = await readFile(file, 'utf8')
    const segments = parseGpxTrack(gpx)
    let best = null

    for (const points of segments) {
      for (const point of points) {
        if (!Number.isFinite(point.ele)) continue
        if (!best || point.ele > best.ele) {
          best = { ele: point.ele, lat: point.lat, lon: point.lon }
        }
      }
    }

    if (best) result = { elevationM: Math.round(best.ele), lat: best.lat, lon: best.lon }
  } catch {
    result = null
  }

  if (elevationCache.size > 1500) elevationCache.delete(elevationCache.keys().next().value)
  elevationCache.set(cacheKey, result)

  return result
}

function summarizeTracks(list) {
  let distanceKm = 0
  let ascentM = 0
  let photoCount = 0

  for (const track of list) {
    distanceKm += Number(track.distanceKm) || 0
    ascentM += Number(track.ascentM) || 0
    photoCount += Number(track.photoCount) || 0
  }

  return {
    count: list.length,
    distanceKm: Math.round(distanceKm * 10) / 10,
    ascentM: Math.round(ascentM),
    photoCount
  }
}

async function computeProfileStats(target, year, allPublic) {
  const list = filterTracksByYear(allPublic, year)
  const summary = summarizeTracks(list)
  const longest = [...list].sort((a, b) => b.distanceKm - a.distanceKm)[0] ?? null
  const highestAscent = [...list].sort((a, b) => b.ascentM - a.ascentM)[0] ?? null

  let highestPlace = null
  let highestTrack = null
  for (const track of list) {
    const point = await highestPointOfTrack(track)
    if (!point) continue
    if (!highestPlace || point.elevationM > highestPlace.elevationM) {
      highestPlace = point
      highestTrack = track
    }
  }

  const months = new Map()
  for (const track of list) {
    const ms = startDateMs(track)
    if (ms === null) continue
    const key = monthKey(ms)
    const date = new Date(ms)
    const entry = months.get(key) ?? {
      count: 0,
      month: date.getUTCMonth() + 1,
      year: date.getUTCFullYear()
    }
    entry.count += 1
    months.set(key, entry)
  }
  const frequentMonth = [...months.values()].sort((a, b) => b.count - a.count)[0] ?? null
  const achievements = []

  if (list.length) {
    const first = [...list].sort((a, b) => (startDateMs(a) ?? 0) - (startDateMs(b) ?? 0))[0]
    achievements.push({
      id: 'first-track',
      title: 'Первый трек',
      text: `Поход «${first.name}»${first.startedAt ? ` — ${String(first.startedAt).slice(0, 10)}` : ''}`
    })
  }

  for (const entry of months.values()) {
    const key = `${entry.year}-${String(entry.month).padStart(2, '0')}`
    const total = list
      .filter((track) => {
        const ms = startDateMs(track)
        return ms !== null && monthKey(ms) === key
      })
      .reduce((sum, track) => sum + (Number(track.distanceKm) || 0), 0)

    if (total >= 100) {
      achievements.push({
        id: 'hundred-km-month',
        title: '100 км за месяц',
        text: `${MONTH_NAMES[entry.month - 1]} ${entry.year}`
      })
      break
    }
  }

  const photoTrack = list.find(
    (track) => track.photoCount >= 3 && track.photoGeotagged === track.photoCount
  )
  if (photoTrack) {
    achievements.push({
      id: 'photos-on-route',
      title: 'Фото на каждой точке',
      text: `В походе «${photoTrack.name}» снимки привязаны к маршруту`
    })
  }

  return {
    period: { year: year ? String(year) : 'all' },
    summary: {
      ...summary,
      // Пока географии нет, число регионов неизвестно — не подменяем нулём
      regionsCount: PROFILE_GEOGRAPHY_AVAILABLE ? 0 : null
    },
    oldestHikeAt: profileOldestHikeAt(target),
    years: profileTrackYears(target),
    records: {
      longest: longest
        ? { trackId: longest.id, slug: longest.slug, name: longest.name, distanceKm: longest.distanceKm }
        : null,
      highestAscent: highestAscent
        ? {
            trackId: highestAscent.id,
            slug: highestAscent.slug,
            name: highestAscent.name,
            ascentM: highestAscent.ascentM
          }
        : null,
      highestPlace: highestTrack && highestPlace
        ? {
            trackId: highestTrack.id,
            slug: highestTrack.slug,
            name: highestTrack.name,
            elevationM: highestPlace.elevationM
          }
        : null,
      mostFrequentMonth: frequentMonth
        ? {
            month: frequentMonth.month,
            year: frequentMonth.year,
            count: frequentMonth.count,
            label: `${MONTH_NAMES[frequentMonth.month - 1]} ${frequentMonth.year}`
          }
        : null
    },
    achievements,
    geography: profileGeography(target)
  }
}

export async function profileStats(target, year) {
  const allPublic = publicTracksOf(target)
  // Версия в ключе: новый трек, фото или подтверждение участия сразу сбрасывают
  // старый кэш, а без изменений тяжёлый пересчёт (включая чтение GPX) не повторяется
  const fingerprint = allPublic
    .map((track) =>
      [
        track.id,
        track.slug || '',
        track.updatedAt || '',
        track.participationStatus || '',
        track.distanceKm,
        track.ascentM,
        track.photoCount,
        track.year
      ].join(':')
    )
    .join('|')
  const key = `profile:stats:${target.id}:${year || 'all'}:${fingerprint}`
  const now = Date.now()
  const hit = cacheStore.get(key)
  if (hit && hit.expiresAt > now) return hit.value

  const value = await computeProfileStats(target, year, allPublic)
  cacheStore.set(key, { value, expiresAt: now + PROFILE_CACHE_TTL_MS })
  if (cacheStore.size > 200) cacheStore.delete(cacheStore.keys().next().value)

  return value
}

export function profileGeography() {
  return PROFILE_GEOGRAPHY_AVAILABLE
    ? { available: true, regions: [] }
    : { available: false, regions: [] }
}

export function profileActivity(target, year) {
  const all = publicTracksOf(target)
  const today = new Date()
  const rangeStart = year
    ? new Date(Date.UTC(year, 0, 1))
    : new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 364))
  const rangeEnd = year
    ? new Date(Date.UTC(year, 11, 31))
    : new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
  const byDay = new Map()
  let totalTracks = 0

  for (const track of all) {
    const ms = startDateMs(track)
    if (ms === null) continue
    if (ms < rangeStart.getTime() || ms > rangeEnd.getTime() + 86400000 - 1) continue

    const date = utcDateKey(new Date(ms))
    if (!date) continue

    let entry = byDay.get(date)
    if (!entry) {
      entry = { date, count: 0, distanceKm: 0, tracks: [] }
      byDay.set(date, entry)
    }
    entry.count += 1
    entry.distanceKm += Number(track.distanceKm) || 0
    entry.tracks.push({ id: track.id, slug: track.slug, name: track.name })
    totalTracks += 1
  }

  const days = [...byDay.values()]
    .map((entry) => ({
      ...entry,
      distanceKm: Math.round(entry.distanceKm * 10) / 10
    }))
    .sort((a, b) => a.date.localeCompare(b.date))

  return {
    start: rangeStart.toISOString().slice(0, 10),
    end: rangeEnd.toISOString().slice(0, 10),
    year: year ? String(year) : 'last-year',
    totalTracks,
    activeDays: days.length,
    days
  }
}

function loadProfilePhotos(target) {
  const publicTracks = publicTracksOf(target)
  const versionRow = db
    .select({
      count: sql`count(*)`,
      maxCreatedAt: sql`max(${photos.createdAt})`
    })
    .from(photos)
    .where(eq(photos.userId, target.id))
    .get()
  const tracksKey = publicTracks.map((track) => `${track.id}:${track.updatedAt || ''}`).join('|')
  const key = `profile:photos:${target.id}:${versionRow?.count}:${versionRow?.maxCreatedAt || ''}:${tracksKey}`

  return cached(key, () => {
    const trackNames = new Map(publicTracks.map((track) => [track.id, track.name]))
    const rows = db
      .select({
        id: photos.id,
        trackId: photos.trackId,
        lat: photos.lat,
        lng: photos.lng,
        takenAt: photos.takenAt,
        caption: photos.caption,
        createdAt: photos.createdAt
      })
      .from(photos)
      .where(eq(photos.userId, target.id))
      .all()
      .filter((row) => row.trackId && trackNames.has(row.trackId))

    rows.sort((a, b) => {
      const aDate = a.takenAt || a.createdAt
      const bDate = b.takenAt || b.createdAt
      const diff = String(bDate).localeCompare(String(aDate))
      return diff || String(b.id).localeCompare(String(a.id))
    })

    return rows.map((row) => ({
      id: row.id,
      lat: row.lat,
      lng: row.lng,
      takenAt: row.takenAt,
      caption: row.caption,
      createdAt: row.createdAt,
      trackId: row.trackId,
      trackName: trackNames.get(row.trackId) ?? '',
      thumbUrl: `/api/photos/${row.id}/thumb`,
      photoUrl: `/api/photos/${row.id}/large`
    }))
  })
}

export function profilePhotos(target, { cursor } = {}) {
  const all = loadProfilePhotos(target)
  const offset = decodeCursor(cursor)
  const page = all.slice(offset, offset + PROFILE_PHOTOS_PAGE_SIZE)
  const nextOffset = offset + page.length

  return {
    photos: page,
    total: all.length,
    nextCursor: nextOffset < all.length ? encodeCursor(nextOffset) : null
  }
}

export function profileGeographyList(target) {
  return profileGeography(target)
}
