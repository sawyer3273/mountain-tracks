import { readFile } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { and, eq, gte, inArray, isNotNull, isNull, lte, ne } from 'drizzle-orm'
import { createError } from 'h3'
import { profileWeightKg } from '#shared/utils/profile'
import { discoverStartDate } from '#shared/utils/trackDate'
import {
  db,
  findUserById,
  photoGroups,
  photos,
  tracks as tracksTable,
  type Photo,
  type PhotoGroup
} from './db'
import { parseGpxPoints, parseGpxTrack } from './gpxPoints'
import {
  bboxAround,
  bboxOfCoords,
  distanceToLinesMeters,
  expandBboxMeters,
  haversineMeters,
  orderPoints,
  pointInBbox,
  parseBbox,
  parseLines,
  type Bbox,
  type LonLat
} from './photoGeo'
import {
  defaultGroupName,
  dissolveGroupIfSmall,
  findPhoto,
  groupMemberRows,
  insertGroupRow,
  listGroupRows,
  photoSettings,
  recalculateGroup,
  type PhotoSettings
} from './photos'
import { computeTrackMetrics } from './trackMetrics'
import { save as saveTrack } from './trackStorage'

// Автопривязка фото: к треку (если он рядом), к группе соседних фото без трека
// или «в ожидание». Геометрию треков читаем из базы (упрощённая линия), а у порога
// привязки и для времени — из GPX; результат кешируем по id и updatedAt трека.

// Допуск при поиске трека по времени съёмки
const TIME_TOLERANCE_MS = 10 * 60 * 1000
// Кеш разобранной геометрии: не больше 64 треков на процесс
const GEOMETRY_CACHE_LIMIT = 64

type TimedPoint = { lat: number; lng: number; time: number }

type TrackGeometry = {
  id: string
  name: string
  bbox: Bbox | null
  lines: LonLat[][]
  gpxPath: string
  stamp: string
}

const geometryCache = new Map<string, { fullLines: LonLat[][]; timedPoints: TimedPoint[] }>()

function cacheKey(track: TrackGeometry): string {
  return `${track.id}:${track.stamp}`
}

// Полная геометрия и точки со временем из GPX. Файл читается один раз на версию
// трека: загрузка пачки фото не должна перечитывать одни и те же файлы
async function readTrackGeometry(
  track: TrackGeometry
): Promise<{ fullLines: LonLat[][]; timedPoints: TimedPoint[] }> {
  const key = cacheKey(track)
  const cached = geometryCache.get(key)
  if (cached) return cached

  let result: { fullLines: LonLat[][]; timedPoints: TimedPoint[] } = {
    fullLines: [],
    timedPoints: []
  }

  try {
    const file = isAbsolute(track.gpxPath) ? track.gpxPath : resolve(process.cwd(), track.gpxPath)
    const gpx = await readFile(file, 'utf8')
    const fullLines = parseGpxPoints(gpx, 1).map((line) =>
      line.map(([lon, lat]) => [lon, lat] as LonLat)
    )
    const timedPoints: TimedPoint[] = []

    for (const segment of parseGpxTrack(gpx)) {
      for (const point of segment) {
        if (!Number.isFinite(point.time)) continue

        timedPoints.push({ lat: point.lat, lng: point.lon, time: point.time as number })
      }
    }

    result = { fullLines, timedPoints }
  } catch {
    // Файл потерян: трек остаётся в базе, просто без полной геометрии
    result = { fullLines: [], timedPoints: [] }
  }

  if (geometryCache.size >= GEOMETRY_CACHE_LIMIT) geometryCache.clear()
  geometryCache.set(key, result)

  return result
}

// Геометрия всех треков пользователя: у новых записей уже есть упрощённая линия
// и bbox, у старых они досчитываются по GPX (как в /api/tracks/overview)
export async function loadTrackGeometries(userId: string): Promise<TrackGeometry[]> {
  const rows = db.select().from(tracksTable).where(eq(tracksTable.userId, userId)).all()

  return rows.map((row) => {
    const lines = parseLines(row.simplifiedCoords)
    const bbox = parseBbox(row.bbox) ?? bboxOfCoords(lines.flat())

    return {
      id: row.id,
      name: row.name,
      bbox,
      lines,
      gpxPath: row.gpxPath,
      stamp: row.updatedAt
    }
  })
}

// Расстояние от фото до трека. Упрощённая линия грубее полной, поэтому вблизи
// порога (или если её нет) уточняем по всем точкам GPX
async function distanceToTrack(
  track: TrackGeometry,
  lat: number,
  lng: number,
  radiusM: number
): Promise<number> {
  if (!track.lines.length) {
    const { fullLines } = await readTrackGeometry(track)

    return fullLines.length ? distanceToLinesMeters(lat, lng, fullLines) : Number.POSITIVE_INFINITY
  }

  const simplified = distanceToLinesMeters(lat, lng, track.lines)

  if (simplified > radiusM * 0.5 && simplified < radiusM * 2 + 50) {
    const { fullLines } = await readTrackGeometry(track)
    if (fullLines.length) return distanceToLinesMeters(lat, lng, fullLines)
  }

  return simplified
}

type NearestTrack = { track: TrackGeometry; distance: number }

// Ближайший трек в пределах радиуса: bbox — грубый фильтр, расстояние — точный
async function findNearestTrack(
  tracks: TrackGeometry[],
  lat: number,
  lng: number,
  radiusM: number
): Promise<NearestTrack | null> {
  let best: NearestTrack | null = null

  for (const track of tracks) {
    if (track.bbox && !pointInBbox(expandBboxMeters(track.bbox, radiusM), lng, lat)) continue

    const distance = await distanceToTrack(track, lat, lng, radiusM)

    if (distance <= radiusM && (!best || distance < best.distance)) {
      best = { track, distance }
    }
  }

  return best
}

// Подходящий трек для выбора вручную: название и расстояние до линии, чтобы было
// видно, какой из треков ближе. distanceM = null — трек найден не по координатам
// (например, по времени съёмки): расстояние до него неизвестно
export type TrackCandidate = { id: string; name: string; distanceM: number | null }

// Все треки, проходящие в радиусе от точки. Тропу могли пройти несколько раз,
// и фото подходит к каждому треку — тогда привязку выбирает пользователь.
// Уточнение по полному GPX (см. distanceToTrack) здесь не нужно: оно двигает
// расстояние на пару метров у порога, а список кандидатов должен считаться быстро
export function findTrackCandidates(
  tracks: TrackGeometry[],
  lat: number,
  lng: number,
  radiusM: number
): TrackCandidate[] {
  const found: TrackCandidate[] = []

  for (const track of tracks) {
    if (!track.lines.length) continue
    if (track.bbox && !pointInBbox(expandBboxMeters(track.bbox, radiusM), lng, lat)) continue

    const distance = distanceToLinesMeters(lat, lng, track.lines)

    if (distance <= radiusM) {
      found.push({ id: track.id, name: track.name, distanceM: Math.round(distance) })
    }
  }

  return found.sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0))
}

// Спорные снимки для страницы «Фото»: у привязанного фото с координатами рядом
// оказалось больше одного трека. Считаем только их — снимки «в группе» и «ждут
// трек» по определению лежат вне радиуса любого трека, выбирать им не из чего
export async function trackCandidatesByPhotoId(
  userId: string,
  rows: Array<{ id: string; lat: number | null; lng: number | null; trackId: string | null }>
): Promise<Map<string, TrackCandidate[]>> {
  const result = new Map<string, TrackCandidate[]>()
  const targets = rows.filter((row) => row.trackId && row.lat !== null && row.lng !== null)

  if (!targets.length) return result

  const tracks = await loadTrackGeometries(userId)
  // Один трек в радиусе — выбора нет, второй искать незачем
  if (tracks.length < 2) return result

  const { trackRadiusM } = photoSettings()

  for (const row of targets) {
    const candidates = findTrackCandidates(tracks, row.lat as number, row.lng as number, trackRadiusM)
    if (candidates.length < 2) continue

    // Текущий трек мог быть привязан вручную или найден по времени и не попасть
    // в радиус: без него в списке не было бы выбранного значения
    if (!candidates.some((candidate) => candidate.id === row.trackId)) {
      const current = tracks.find((track) => track.id === row.trackId)

      candidates.unshift({ id: row.trackId as string, name: current?.name ?? '', distanceM: null })
    }

    result.set(row.id, candidates)
  }

  return result
}

// Трек, в интервал времени которого попадает съёмка (с допуском 10 минут),
// и ближайшая по времени точка этого трека
async function findTrackByTime(tracks: TrackGeometry[], takenAt: string) {
  const takenMs = Date.parse(takenAt)
  if (!Number.isFinite(takenMs)) return null

  let best:
    | { track: TrackGeometry; point: TimedPoint; outside: number; delta: number }
    | null = null

  for (const track of tracks) {
    const { timedPoints } = await readTrackGeometry(track)
    if (timedPoints.length < 2) continue

    const first = timedPoints[0].time
    const last = timedPoints[timedPoints.length - 1].time

    // Фото снято до начала или после конца трека больше чем на 10 минут — не он
    if (takenMs < first - TIME_TOLERANCE_MS || takenMs > last + TIME_TOLERANCE_MS) continue

    let nearest = timedPoints[0]

    for (const point of timedPoints) {
      if (Math.abs(point.time - takenMs) < Math.abs(nearest.time - takenMs)) nearest = point
    }

    const outside = takenMs < first ? first - takenMs : takenMs > last ? takenMs - last : 0
    const delta = Math.abs(nearest.time - takenMs)

    // Сначала трек, который содержит время, потом — ближайшая точка
    if (!best || outside < best.outside || (outside === best.outside && delta < best.delta)) {
      best = { track, point: nearest, outside, delta }
    }
  }

  return best
}

export type PhotoLinkResult = {
  trackId: string | null
  groupId: string | null
  positionSource: string
}

// Группа могла «поредеть» после отвязки фото: маленькую расформировываем,
// оставшуюся пересчитываем
function refreshGroup(groupId: string, settings: PhotoSettings): void {
  const group = db.select().from(photoGroups).where(eq(photoGroups.id, groupId)).get()
  if (!group) return

  dissolveGroupIfSmall(groupId, settings.groupMinSize)
}

// Соседи для будущей группы: фото без трека в радиусе PHOTO_GROUP_RADIUS_M,
// снимки не дальше PHOTO_GROUP_MAX_GAP_HOURS друг от друга (если время есть
// у обоих). Сначала грубый фильтр по bbox — его использует индекс
function findGroupCandidates(
  userId: string,
  photo: Photo,
  lat: number,
  lng: number,
  settings: PhotoSettings
): Photo[] {
  const bbox = bboxAround(lat, lng, settings.groupRadiusM)
  const gapMs = settings.groupMaxGapHours * 60 * 60 * 1000
  const takenMs = photo.takenAt ? Date.parse(photo.takenAt) : Number.NaN

  const rows = db
    .select()
    .from(photos)
    .where(
      and(
        eq(photos.userId, userId),
        ne(photos.id, photo.id),
        isNull(photos.trackId),
        isNotNull(photos.lat),
        isNotNull(photos.lng),
        gte(photos.lat, bbox[0][1]),
        lte(photos.lat, bbox[1][1]),
        gte(photos.lng, bbox[0][0]),
        lte(photos.lng, bbox[1][0])
      )
    )
    .all()

  return rows.filter((row) => {
    if (row.lat === null || row.lng === null) return false

    const distance = haversineMeters(lat, lng, row.lat, row.lng)
    if (distance > settings.groupRadiusM) return false

    if (Number.isFinite(takenMs) && row.takenAt) {
      const otherMs = Date.parse(row.takenAt)
      if (Number.isFinite(otherMs) && Math.abs(otherMs - takenMs) > gapMs) return false
    }

    return true
  })
}

// Объединение фото в группу внутри транзакции: параллельные загрузки не должны
// создавать по две группы на одни и те же снимки
function groupPhotoWithNeighbours(
  userId: string,
  photo: Photo,
  candidates: Photo[],
  settings: PhotoSettings
): PhotoLinkResult {
  const groupIds = [
    ...new Set(candidates.map((row) => row.groupId).filter((id): id is string => Boolean(id)))
  ]

  const targetGroupId = db.transaction((tx) => {
    let target: string | null = null

    if (groupIds.length) {
      // Целевая группа — та, где больше всего кандидатов; остальные сольём в неё
      const counts = new Map<string, number>()

      for (const row of candidates) {
        if (!row.groupId) continue
        counts.set(row.groupId, (counts.get(row.groupId) ?? 0) + 1)
      }

      const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1])

      for (const [groupId] of ordered) {
        // Группу могли удалить параллельно — проверяем, что она ещё существует
        const found = tx
          .select()
          .from(photoGroups)
          .where(and(eq(photoGroups.id, groupId), eq(photoGroups.userId, userId)))
          .get()

        if (found) {
          target = groupId
          break
        }
      }
    }

    if (!target) {
      target = insertGroupRow(
        userId,
        defaultGroupName(photo.takenAt ?? photo.createdAt),
        photo.takenAt
      ).id
    } else {
      // Слияние: фото из остальных групп переезжают в целевую, пустые группы удаляем
      for (const groupId of groupIds) {
        if (groupId === target) continue

        tx.update(photos)
          .set({ groupId: target })
          .where(and(eq(photos.groupId, groupId), eq(photos.userId, userId)))
          .run()
        tx.delete(photoGroups)
          .where(and(eq(photoGroups.id, groupId), eq(photoGroups.userId, userId)))
          .run()
      }
    }

    const ids = [photo.id, ...candidates.map((row) => row.id)]

    tx.update(photos)
      .set({ trackId: null, groupId: target })
      .where(and(inArray(photos.id, ids), eq(photos.userId, userId)))
      .run()

    return target
  })

  recalculateGroup(targetGroupId)

  return { trackId: null, groupId: targetGroupId, positionSource: photo.positionSource }
}

// Привязка одного фото: время -> трек, координаты -> ближайший трек, иначе группа
// соседей или «ждёт трек». Всегда фильтруем по userId: чужие треки не участвуют
export async function assignPhoto(
  userId: string,
  photoId: string,
  knownTracks: TrackGeometry[] | null = null
): Promise<PhotoLinkResult | null> {
  const photo = findPhoto(userId, photoId)
  if (!photo) return null

  const settings = photoSettings()
  const previousGroupId = photo.groupId
  const previousTrackId = photo.trackId
  const tracks = knownTracks ?? (await loadTrackGeometries(userId))
  const lat = photo.lat
  const lng = photo.lng

  function finish(result: PhotoLinkResult): PhotoLinkResult {
    // Фото ушло из трека, где было выбрано обложкой: возвращаем автоматический
    // выбор — иначе на обложке остался бы снимок чужого трека
    if (previousTrackId && previousTrackId !== result.trackId) {
      db.update(tracksTable)
        .set({ coverPhotoId: null })
        .where(
          and(
            eq(tracksTable.id, previousTrackId),
            eq(tracksTable.userId, userId),
            eq(tracksTable.coverPhotoId, photo.id)
          )
        )
        .run()
    }

    if (previousGroupId && previousGroupId !== result.groupId) {
      refreshGroup(previousGroupId, settings)
    }

    return result
  }

  // (а) Координат нет: пробуем найти трек по времени съёмки
  if (lat === null || lng === null) {
    if (photo.takenAt) {
      const match = await findTrackByTime(tracks, photo.takenAt)

      if (match) {
        db.update(photos)
          .set({
            lat: match.point.lat,
            lng: match.point.lng,
            trackId: match.track.id,
            groupId: null,
            positionSource: 'time'
          })
          .where(and(eq(photos.id, photo.id), eq(photos.userId, userId)))
          .run()

        return finish({ trackId: match.track.id, groupId: null, positionSource: 'time' })
      }
    }

    db.update(photos)
      .set({ trackId: null, groupId: null, positionSource: 'none' })
      .where(and(eq(photos.id, photo.id), eq(photos.userId, userId)))
      .run()

    return finish({ trackId: null, groupId: null, positionSource: 'none' })
  }

  // (б) Координаты есть: ближайший трек в пределах PHOTO_TRACK_RADIUS_M
  const nearest = await findNearestTrack(tracks, lat, lng, settings.trackRadiusM)

  if (nearest) {
    db.update(photos)
      .set({ trackId: nearest.track.id, groupId: null })
      .where(and(eq(photos.id, photo.id), eq(photos.userId, userId)))
      .run()

    return finish({ trackId: nearest.track.id, groupId: null, positionSource: photo.positionSource })
  }

  // (в) Трека рядом нет: ищем соседние фото и собираем группу
  const candidates = findGroupCandidates(userId, photo, lat, lng, settings)

  if (candidates.length + 1 >= settings.groupMinSize) {
    return finish(groupPhotoWithNeighbours(userId, photo, candidates, settings))
  }

  // (г) Соседей мало: фото ждёт трек или следующие снимки
  db.update(photos)
    .set({ trackId: null, groupId: null })
    .where(and(eq(photos.id, photo.id), eq(photos.userId, userId)))
    .run()

  return finish({ trackId: null, groupId: null, positionSource: photo.positionSource })
}

// После разделения трека или другой массовой смены геометрии: заново определяем
// привязку всех фото пользователя — к ближайшему треку, по времени съёмки или в
// группу соседей. Геометрию читаем один раз на всю пачку
export async function reassignPhotos(userId: string): Promise<number> {
  const tracks = await loadTrackGeometries(userId)
  const rows = db
    .select({ id: photos.id })
    .from(photos)
    .where(eq(photos.userId, userId))
    .all()

  for (const row of rows) {
    await assignPhoto(userId, row.id, tracks)
  }

  return rows.length
}

// Появление трека (загрузка или изменение геометрии): фото без трека, лежащие
// в радиусе от его линии, привязываются к нему. Если фото ближе к другому треку,
// его привяжет загрузка того трека — так у каждого фото остаётся ближайший трек
export async function attachPhotosToTrack(userId: string, trackId: string): Promise<number> {
  const settings = photoSettings()
  const tracks = await loadTrackGeometries(userId)

  if (!tracks.some((track) => track.id === trackId)) return 0

  const rows = db
    .select()
    .from(photos)
    .where(
      and(
        eq(photos.userId, userId),
        isNull(photos.trackId),
        isNotNull(photos.lat),
        isNotNull(photos.lng)
      )
    )
    .all()

  const matched: string[] = []
  const affectedGroups = new Set<string>()

  for (const row of rows) {
    if (row.lat === null || row.lng === null) continue

    const nearest = await findNearestTrack(tracks, row.lat, row.lng, settings.trackRadiusM)
    if (!nearest || nearest.track.id !== trackId) continue

    matched.push(row.id)
    if (row.groupId) affectedGroups.add(row.groupId)
  }

  if (matched.length) {
    db.update(photos)
      .set({ trackId, groupId: null })
      .where(and(inArray(photos.id, matched), eq(photos.userId, userId)))
      .run()
  }

  // Группы, потерявшие фото, пересчитываем; те, что стали меньше минимума, распускаем
  for (const groupId of affectedGroups) refreshGroup(groupId, settings)

  for (const group of listGroupRows(userId)) {
    if (groupMemberRows(group.id).length < settings.groupMinSize) {
      dissolveGroupIfSmall(group.id, settings.groupMinSize)
    }
  }

  return matched.length
}

// После правки геометрии трека: фото, которые теперь лежат дальше
// PHOTO_TRACK_RADIUS_M от новой линии, отвязываем и прогоняем через обычную
// привязку (ближайший трек, группа соседей или «ждёт трек»), а затем привязываем
// к треку снимки, которые к нему приблизились. Так после удаления «битых» точек
// фото не остаются висеть над прежней, уже не существующей линией
export async function refreshPhotosForTrack(
  userId: string,
  trackId: string
): Promise<{ detached: number; attached: number }> {
  const settings = photoSettings()
  const tracks = await loadTrackGeometries(userId)
  const track = tracks.find((item) => item.id === trackId)

  if (!track) return { detached: 0, attached: 0 }

  const rows = db
    .select()
    .from(photos)
    .where(and(eq(photos.userId, userId), eq(photos.trackId, trackId)))
    .all()

  const detachedIds: string[] = []

  for (const row of rows) {
    if (row.lat === null || row.lng === null) continue

    const distance = await distanceToTrack(track, row.lat, row.lng, settings.trackRadiusM)

    if (distance > settings.trackRadiusM) detachedIds.push(row.id)
  }

  if (detachedIds.length) {
    // Сначала отвязываем все сразу, потом привязываем по одному: assignPhoto может
    // собрать из них группу, а она не должна включать фото, привязанные к треку
    db.update(photos)
      .set({ trackId: null, groupId: null })
      .where(and(inArray(photos.id, detachedIds), eq(photos.userId, userId)))
      .run()

    // Если среди отвязанных было выбранное фото обложки, возвращаем автоматический выбор
    db.update(tracksTable)
      .set({ coverPhotoId: null })
      .where(
        and(
          eq(tracksTable.id, trackId),
          eq(tracksTable.userId, userId),
          inArray(tracksTable.coverPhotoId, detachedIds)
        )
      )
      .run()

    for (const photoId of detachedIds) await assignPhoto(userId, photoId)
  }

  const attached = await attachPhotosToTrack(userId, trackId)

  return { detached: detachedIds.length, attached }
}

function escapeXml(value: string): string {
  return String(value ?? '').replace(
    /[<>&'"]/g,
    (char) =>
      ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[char] as string
  )
}

// GPX из точек фото: имя группы и точки в порядке съёмки (или по соседству)
function buildGpxFromPhotos(
  name: string,
  points: Array<{ lat: number; lng: number; takenAt: string | null }>
): string {
  const body = points
    .map((point) => {
      const time = point.takenAt ? `<time>${new Date(point.takenAt).toISOString()}</time>` : ''

      return `<trkpt lat="${point.lat.toFixed(7)}" lon="${point.lng.toFixed(7)}">${time}</trkpt>`
    })
    .join('')

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Трекаем" xmlns="http://www.topografix.com/GPX/1/1">',
    `<trk><name>${escapeXml(name)}</name><trkseg>${body}</trkseg></trk>`,
    '</gpx>'
  ].join('\n')
}

// Превращение группы в трек: имя группы, линия по точкам фото. Фото привязываются
// к новому треку, группа удаляется. null — если группы у пользователя нет
export async function convertGroupToTrack(userId: string, groupId: string) {
  const group: PhotoGroup | undefined = db
    .select()
    .from(photoGroups)
    .where(and(eq(photoGroups.id, groupId), eq(photoGroups.userId, userId)))
    .get()

  if (!group) return null

  const members = groupMemberRows(groupId).filter(
    (row): row is Photo & { lat: number; lng: number } => row.lat !== null && row.lng !== null
  )

  if (members.length < 2) {
    throw createError({
      statusCode: 400,
      message: 'В группе меньше двух фото с координатами — трек не построить'
    })
  }

  const ordered = orderPoints(
    members.map((row) => ({ lat: row.lat, lng: row.lng, takenAt: row.takenAt }))
  )
  const name = `${group.name} (создан из фото)`
  const gpx = buildGpxFromPhotos(name, ordered)
  const owner = findUserById(userId)
  const metrics = computeTrackMetrics(gpx, profileWeightKg(owner?.weightKg ?? null))
  const date = discoverStartDate(gpx)

  // GPX пишется на диск и в базу тем же путём, что и обычная загрузка трека
  const track = await saveTrack(userId, { name, gpx, metrics, date })

  db.transaction((tx) => {
    tx.update(photos)
      .set({ trackId: track.id, groupId: null })
      .where(and(eq(photos.groupId, groupId), eq(photos.userId, userId)))
      .run()
    tx.delete(photoGroups)
      .where(and(eq(photoGroups.id, groupId), eq(photoGroups.userId, userId)))
      .run()
  })

  return track
}





