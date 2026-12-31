import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { and, count, desc, eq, gte, inArray, isNotNull, lte, ne, sql } from 'drizzle-orm'
import { createError } from 'h3'
import {
  DATE_SOURCE_UPLOAD,
  isTrackDateSource,
  sortTracksByDate,
  trackDateIso
} from '#shared/utils/trackDate'
import { profileWeightKg } from '#shared/utils/profile'
import {
  TRACK_DESCRIPTION_MAX_LENGTH,
  trackSlugBaseFromName,
  validateTrackSlug
} from '#shared/utils/trackSlug'
import {
  TRACK_HIDDEN,
  TRACK_PUBLIC,
  isTrackVisibility,
  normalizeTrackVisibility
} from '#shared/utils/trackVisibility'
import {
  applyTrackListFilters,
  normalizeDifficultyTrackFields
} from '#shared/utils/trackDifficulty'
import {
  BBOX_DEFAULT_LIMIT,
  BBOX_MAX_LIMIT,
  LOD_LOW,
  LOD_MID,
  lodForZoom
} from '#shared/utils/trackView'
import {
  db,
  findUserById,
  photos as photosTable,
  trackParticipants as trackParticipantsTable,
  tracks as tracksTable,
  users as usersTable
} from './db'
import { formatEditorSegments, formatGpxFromTrackSegments, parseGpxTrack } from './gpxPoints'
import { clearCompanionsCache } from './companionsCache'
import { appendReverseSegments } from './trackReverse'
import { clearProfileCache } from './profileData'
import { publicUserProfileFields } from './profilePublic'
import {
  dropTrackSlugHistory,
  isTrackSlugTaken,
  saveTrackSlugHistory,
  uniqueTrackSlug
} from './trackSlug'
import { computeTrackMetrics } from './trackMetrics'
import { explainDifficulty } from './trackDifficulty'
import { difficultyColumnsFromGpx } from './trackDifficultyStore'
import {
  badgeAudienceUserIds,
  badgeMetaColumnsFromGpx,
  refreshBadgesForTrack,
  refreshBadgesForUsers,
  safeRecalculateUserBadges
} from './badgeEngine'
import {
  buildTrackGeometry,
  geometryColumns,
  isValidBbox,
  isValidOverviewCoords
} from './trackOverview'
import { detachWidgetTrack } from './widgets'
import { listSummitsForTrackIds, scheduleTrackSummits } from './trackSummits'

// Метаданные треков живут в SQLite (таблица tracks), а сами GPX-файлы — на диске:
// data/tracks/<userId>/<trackId>.gpx. В базе только путь (gpx_path), поэтому
// перенос файлов не требует изменений в базе и наоборот. Каталог тот же, что был
// у файлового хранилища, — старые треки открываются без перекладывания файлов.
// Каталог можно переопределить переменной окружения TRACKS_DIR (удобно для тестов);
// GPX_DIR оставлен для совместимости с прежними настройками
const GPX_DIR =
  process.env.TRACKS_DIR || process.env.GPX_DIR || join(process.cwd(), 'data', 'tracks')

const NAME_MAX_LENGTH = 120
export const MAX_GPX_BYTES = 10 * 1024 * 1024

// Явное число или null: в старых записях метрики могли быть строками, а в API
// такие значения попадать не должны
function finiteOrNull(value) {
  const number = Number(value)

  return value === null || value === undefined || !Number.isFinite(number) ? null : number
}

// Геометрия обзора хранится JSON-текстом: битую или чужую строку считаем
// отсутствующей и пересчитываем по GPX-файлу
function parseJson(value) {
  if (typeof value !== 'string' || !value) return null

  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

// Поля геометрии для записи в базу: обычная линия обзора, две версии LOD и
// числовые границы для индексного поиска по видимой области карты
function geometryFieldsFromGpx(gpx) {
  return geometryColumns(buildTrackGeometry(gpx))
}

// Поля сложности для ответа API. Разбивку балла считаем той же функцией, что и
// расчёт, — интерфейсу не нужно повторять коэффициенты в браузере
function difficultyFieldsOf(row) {
  const fields = normalizeDifficultyTrackFields(row)

  if (fields.difficultyStatus === 'ok') {
    fields.difficultyBreakdown = explainDifficulty({
      distanceKm: Number(row.distanceKm) || 0,
      ascentM: Number(row.ascentM) || 0,
      maxElevationM: fields.maxElevationM,
      steepSharePct: fields.steepSharePct,
      steepDescentSharePct: fields.steepDescentSharePct
    })
  }

  return fields
}

// Строка таблицы -> метаданные трека в том виде, в котором их знает остальной код.
// Даты у треков прошлой версии могут быть пустыми, метрики калорий — отсутствовать
function rowToTrack(row) {
  const coords = parseJson(row.simplifiedCoords)
  const bbox = parseJson(row.bbox)

  return {
    id: row.id,
    name: row.name,
    slug: row.slug ?? null,
    description: row.description ?? null,
    createdAt: row.createdAt,
    // Дата похода: ISO-строка в UTC, источник — gpx, metadata, upload или manual
    startedAt: trackDateIso(row.startedAt),
    dateSource: isTrackDateSource(row.dateSource) ? row.dateSource : null,
    uploadedAt: trackDateIso(row.uploadedAt),
    distanceKm: finiteOrNull(row.distanceKm) ?? 0,
    ascentM: finiteOrNull(row.ascentM) ?? 0,
    descentM: finiteOrNull(row.descentM) ?? 0,
    // Время в движении: null, если оно не посчитано (треки до появления метрик)
    movingTimeMin: finiteOrNull(row.movingTimeMin),
    // kcal — «всего» (с обменом покоя), kcalActive — без него
    kcal: finiteOrNull(row.kcal),
    kcalActive: finiteOrNull(row.kcalActive),
    timeEstimated: row.timeEstimated === true,
    ...difficultyFieldsOf(row),
    // Упрощённая линия: у треков прошлой версии её нет — посчитаем при первом
    // запросе обзора и запишем в базу
    coords: isValidOverviewCoords(coords) ? coords : null,
    bbox: isValidBbox(bbox) ? bbox : null,
    // Трек правили в редакторе, и сохранён ли оригинал GPX для «вернуть исходный»
    edited: Boolean(row.pointsEditedAt),
    hasOriginal: Boolean(row.originalGpxPath),
    // Трек дополнен обратным путём (туда и обратно) админом.
    // Путь к резервной копии GPX и id админа наружу не отдаём — это служебные поля
    reverseAppended: Boolean(row.reverseAppendedAt),
    reverseAppendedAt: trackDateIso(row.reverseAppendedAt),
    // public — трек можно встраивать в виджеты, private — нельзя,
    // hidden — ещё и не находится поиском у других пользователей
    visibility: normalizeTrackVisibility(row.visibility),
    // Выбранное владельцем главное фото обложки; null — автоматически
    coverPhotoId: row.coverPhotoId ?? null,
    gpxPath: row.gpxPath
  }
}

// Метаданные без служебных полей: список треков в API лишних полей не содержит,
// формат ответов остаётся тем же, что у файлового хранилища
function toPublicMeta({ coords, bbox, gpxPath, descentM, ...meta } = {}) {
  return meta
}

function normalizeName(value) {
  const name = typeof value === 'string' ? value.trim() : ''

  if (!name) throw createError({ statusCode: 400, message: 'Укажите название трека' })

  return name.length > NAME_MAX_LENGTH ? name.slice(0, NAME_MAX_LENGTH) : name
}

// Описание для публичной страницы: пустая строка очищает поле, длинный текст
// обрезаем до лимита, чтобы страница не разрослась
function normalizeDescription(value) {
  if (value === null || value === undefined) return null

  const text = String(value).trim()

  return text ? text.slice(0, TRACK_DESCRIPTION_MAX_LENGTH) : null
}

// Метрики считает сервер (computeTrackMetrics), поэтому здесь только страховка
// от нечисловых значений: длина — с точностью до 10 м, остальное — целыми
function normalizeDistance(value) {
  const number = Number(value)

  return Number.isFinite(number) && number > 0 ? Math.round(number * 100) / 100 : 0
}

function normalizeWhole(value) {
  const number = Number(value)

  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0
}

// Калорий может не быть: в профиле не указан вес — тогда пишем null
function normalizeKcal(value) {
  const number = Number(value)

  return Number.isFinite(number) && number > 0 ? Math.round(number / 10) * 10 : null
}

// Путь из базы -> абсолютный путь к файлу. Храним относительный путь от корня
// проекта, поэтому каталог с данными можно переносить вместе с проектом
function gpxFilePath(storedPath) {
  if (typeof storedPath !== 'string' || !storedPath) return null

  return isAbsolute(storedPath) ? storedPath : resolve(process.cwd(), storedPath)
}

// Путь для новой записи: имя файла — сгенерированный uuid, пользовательские
// строки в путь не попадают
function gpxRelativePath(userId, trackId) {
  return relative(process.cwd(), join(GPX_DIR, userId, `${trackId}.gpx`))
}

// Сколько треков у пользователя: считает база, GPX читать не нужно
export async function countTracks(userId) {
  const result = db
    .select({ value: count() })
    .from(tracksTable)
    .where(eq(tracksTable.userId, userId))
    .get()

  return result?.value ?? 0
}

// Участие пользователя в чужих треках: заявки и подтверждённое участие.
// Отклонённые заявки в список не попадают — трек для человека закрыт
function participationsOf(userId) {
  return db
    .select({ trackId: trackParticipantsTable.trackId, status: trackParticipantsTable.status })
    .from(trackParticipantsTable)
    .where(
      and(
        eq(trackParticipantsTable.userId, userId),
        ne(trackParticipantsTable.status, 'rejected')
      )
    )
    .all()
}

// Треки, в которых пользователь участник (или ждёт подтверждения), вместе с
// владельцем: в списке они стоят рядом со своими и помечены статусом участия
function sharedTracksOf(userId, excludeIds = []) {
  const parts = participationsOf(userId).filter((part) => !excludeIds.includes(part.trackId))

  if (!parts.length) return []

  const statuses = new Map(parts.map((part) => [part.trackId, part.status]))
  const rows = db
    .select({
      track: tracksTable,
      ownerLogin: usersTable.login,
      ownerDisplayName: usersTable.displayName,
      ownerUsername: usersTable.username,
      ownerVisibility: usersTable.profileVisibility
    })
    .from(tracksTable)
    .innerJoin(usersTable, eq(usersTable.id, tracksTable.userId))
    .where(inArray(tracksTable.id, [...statuses.keys()]))
    .all()

  return rows.map(({ track, ownerLogin, ownerDisplayName, ownerUsername, ownerVisibility }) => ({
    ...rowToTrack(track),
    ownerId: track.userId,
    ownerName: ownerDisplayName || ownerLogin,
    ownerUsername: ownerUsername ?? null,
    ownerProfileHidden: ownerVisibility === 'hidden',
    participationStatus: statuses.get(track.id) ?? null
  }))
}

// Владелец для строк выбранного пользователя: у своих треков его в ответе нет,
// а интерфейсу карты и 3D он нужен так же, как в обзоре всех треков
export function withTrackOwner(tracks, owner) {
  const info = publicUserProfileFields(owner)
  if (!info) return tracks

  return tracks.map((track) => {
    if (track.ownerName) return track

    return {
      ...track,
      ownerId: track.ownerId || owner.id,
      ownerName: info.name,
      ownerUsername: info.username,
      ownerProfileHidden: info.profileHidden
    }
  })
}

// Список метаданных пользователя, новые треки — первыми: по дате похода, а у треков
// без неё — по дате записи (см. shared/utils/trackDate.js). Сюда же попадают чужие
// треки, куда человек подал заявку или уже принят участником
export async function list(userId, filters = {}) {
  const rows = db.select().from(tracksTable).where(eq(tracksTable.userId, userId)).all()
  const own = rows.map(rowToTrack)
  const ownIds = rows.map((row) => row.id)
  const shared = sharedTracksOf(userId, ownIds)
  const sorted = sortTracksByDate([...own, ...shared])
  const metas = applyTrackListFilters(sorted, filters).map(toPublicMeta)
  // Вершины рядом с треком едут вместе со списком: карта и страницы треков
  // показывают их, не делая отдельный запрос на каждый трек
  const summits = listSummitsForTrackIds(metas.map((track) => track.id))

  return metas.map((meta) => ({ ...meta, summits: summits.get(meta.id) ?? [] }))
}

// Сколько найденных строк отдаём: поиск идёт по всей базе, а в панель списка должно
// попасть немного — иначе ответ растёт вместе с числом треков
export const SEARCH_TRACKS_LIMIT = 20

// Поля строки списка для поиска: метаданные плюс владелец. Геометрию (coords/bbox)
// не выбираем — это самая тяжёлая часть строки, а найденные треки в список идут
// без линий на карте (карта по-прежнему рисует одного владельца за раз)
const SEARCH_COLUMNS = {
  id: tracksTable.id,
  ownerId: tracksTable.userId,
  ownerName: usersTable.login,
  ownerDisplayName: usersTable.displayName,
  ownerUsername: usersTable.username,
  ownerProfileVisibility: usersTable.profileVisibility,
  name: tracksTable.name,
  slug: tracksTable.slug,
  description: tracksTable.description,
  startedAt: tracksTable.startedAt,
  dateSource: tracksTable.dateSource,
  distanceKm: tracksTable.distanceKm,
  ascentM: tracksTable.ascentM,
  difficultyStatus: tracksTable.difficultyStatus,
  difficultyScore: tracksTable.difficultyScore,
  difficultyLevel: tracksTable.difficultyLevel,
  maxElevationM: tracksTable.maxElevationM,
  minElevationM: tracksTable.minElevationM,
  avgSlopePct: tracksTable.avgSlopePct,
  maxSlopePct: tracksTable.maxSlopePct,
  steepSharePct: tracksTable.steepSharePct,
  steepShare35Pct: tracksTable.steepShare35Pct,
  steepDescentSharePct: tracksTable.steepDescentSharePct,
  estimatedTimeH: tracksTable.estimatedTimeH,
  difficultyVersion: tracksTable.difficultyVersion,
  difficultyUpdatedAt: tracksTable.difficultyUpdatedAt,
  movingTimeMin: tracksTable.movingTimeMin,
  kcal: tracksTable.kcal,
  kcalActive: tracksTable.kcalActive,
  timeEstimated: tracksTable.timeEstimated,
  uploadedAt: tracksTable.uploadedAt,
  createdAt: tracksTable.createdAt,
  visibility: tracksTable.visibility
}

// Поиск треков по названию среди всех пользователей: панель списка находит чужой
// трек, не открывая человека в блоке справа. Регистр не важен, ищется подстрока.
// Пустой запрос ничего не ищет — список остаётся прежним
export function searchTracks(query, { limit = SEARCH_TRACKS_LIMIT } = {}) {
  const term = typeof query === 'string' ? query.trim() : ''

  if (!term) return { query: '', total: 0, limit: 0, tracks: [] }

  const capped = Math.min(
    Math.max(Math.trunc(Number(limit)) || SEARCH_TRACKS_LIMIT, 1),
    SEARCH_TRACKS_LIMIT
  )
  // Служебные символы шаблона экранируем: иначе «%» в запросе значил бы «что угодно».
  // Регистр убираем своей функцией mt_lower (см. server/utils/db.ts): встроенный
  // lower() в SQLite понимает только латиницу, а названия треков у нас русские
  const pattern = `%${term.toLowerCase().replace(/[\\%_]/g, (char) => `\\${char}`)}%`
  const matches = sql`mt_lower(${tracksTable.name}) like ${pattern} escape '\\'`
  // Скрытые треки в поиск не попадают: владелец сам решил, что их не должно
  // быть видно другим пользователям
  const visible = and(matches, ne(tracksTable.visibility, TRACK_HIDDEN))

  const rows = db
    .select(SEARCH_COLUMNS)
    .from(tracksTable)
    .innerJoin(usersTable, eq(usersTable.id, tracksTable.userId))
    .where(visible)
    // Новые — первыми, как и в остальных списках. В SQLite NULL в started_at при DESC
    // уходит в конец, поэтому треки без даты похода оказываются последними
    .orderBy(desc(tracksTable.startedAt), desc(tracksTable.createdAt))
    .limit(capped)
    .all()

  const total = db.select({ value: count() }).from(tracksTable).where(visible).get()?.value ?? 0

  return {
    query: term,
    total,
    limit: capped,
    tracks: rows.map((row) => {
      const { ownerId, ownerName, ownerDisplayName, ownerUsername, ownerProfileVisibility, ...rest } = row

      return {
        ...toPublicMeta(rowToTrack(rest)),
        ownerId,
        ownerName: ownerDisplayName || ownerName,
        ownerUsername: ownerUsername ?? null,
        ownerProfileHidden: ownerProfileVisibility === 'hidden'
      }
    })
  }
}

// Пересчёт геометрии строки по её GPX-файлу: нужен старым трекам без числовых
// границ/LOD и скрипту бэкфилла. Обновляет только геометрические поля
async function rebuildRowGeometry(row) {
  const file = gpxFilePath(row.gpxPath)
  if (!file) return null

  try {
    const gpx = await readFile(file, 'utf8')
    const built = buildTrackGeometry(gpx)

    if (!built.coords.length) return null

    db.update(tracksTable)
      .set({ ...geometryColumns(built), updatedAt: new Date().toISOString() })
      .where(eq(tracksTable.id, row.id))
      .run()

    return built
  } catch {
    return null
  }
}

// Треки всех пользователей в видимой области карты: только публичные, с индексным
// пересечением bbox, геометрией выбранного по масштабу уровня детализации и
// ограничением количества строк. Приватные и скрытые треки сюда не попадают
export async function tracksInBbox({
  minLon,
  minLat,
  maxLon,
  maxLat,
  zoom,
  limit = BBOX_DEFAULT_LIMIT
} = {}) {
  const lod = lodForZoom(zoom)
  const cappedLimit = Math.min(
    Math.max(Math.trunc(Number(limit)) || BBOX_DEFAULT_LIMIT, 1),
    BBOX_MAX_LIMIT
  )
  const coordsColumn =
    lod === LOD_LOW
      ? tracksTable.geomLow
      : lod === LOD_MID
        ? tracksTable.geomMid
        : tracksTable.simplifiedCoords
  const inBbox = and(
    eq(tracksTable.visibility, TRACK_PUBLIC),
    isNotNull(tracksTable.minLat),
    lte(tracksTable.minLat, maxLat),
    gte(tracksTable.maxLat, minLat),
    lte(tracksTable.minLon, maxLon),
    gte(tracksTable.maxLon, minLon)
  )

  const total = db.select({ value: count() }).from(tracksTable).where(inBbox).get()?.value ?? 0
  const rows = db
    .select({
      id: tracksTable.id,
      ownerId: tracksTable.userId,
      ownerName: usersTable.login,
      ownerDisplayName: usersTable.displayName,
      ownerUsername: usersTable.username,
      ownerProfileVisibility: usersTable.profileVisibility,
      name: tracksTable.name,
      slug: tracksTable.slug,
      startedAt: tracksTable.startedAt,
      distanceKm: tracksTable.distanceKm,
      ascentM: tracksTable.ascentM,
      difficultyStatus: tracksTable.difficultyStatus,
      difficultyScore: tracksTable.difficultyScore,
      difficultyLevel: tracksTable.difficultyLevel,
      maxElevationM: tracksTable.maxElevationM,
      minElevationM: tracksTable.minElevationM,
      avgSlopePct: tracksTable.avgSlopePct,
      maxSlopePct: tracksTable.maxSlopePct,
      steepSharePct: tracksTable.steepSharePct,
      steepShare35Pct: tracksTable.steepShare35Pct,
      steepDescentSharePct: tracksTable.steepDescentSharePct,
      estimatedTimeH: tracksTable.estimatedTimeH,
      difficultyVersion: tracksTable.difficultyVersion,
      difficultyUpdatedAt: tracksTable.difficultyUpdatedAt,
      coords: coordsColumn,
      bbox: tracksTable.bbox,
      gpxPath: tracksTable.gpxPath
    })
    .from(tracksTable)
    .innerJoin(usersTable, eq(usersTable.id, tracksTable.userId))
    .where(inBbox)
    .orderBy(desc(tracksTable.startedAt), desc(tracksTable.createdAt))
    .limit(cappedLimit)
    .all()

  const tracks = []

  for (const row of rows) {
    let coords = parseJson(row.coords)
    let bbox = parseJson(row.bbox)

    // Старый трек или строка после миграции: пересчитываем по файлу один раз и
    // записываем в базу, чтобы следующий запрос обошёлся без чтения GPX
    if (!isValidOverviewCoords(coords) || !isValidBbox(bbox)) {
      const rebuilt = await rebuildRowGeometry(row)

      if (rebuilt) {
        bbox = rebuilt.bbox
        coords =
          lod === LOD_LOW
            ? rebuilt.geomLow
            : lod === LOD_MID
              ? rebuilt.geomMid
              : rebuilt.coords
      }
    }

    if (!isValidOverviewCoords(coords)) continue

    tracks.push({
      id: row.id,
      ownerId: row.ownerId,
      ownerName: row.ownerDisplayName || row.ownerName,
      ownerUsername: row.ownerUsername ?? null,
      ownerProfileHidden: row.ownerProfileVisibility === 'hidden',
      name: row.name,
      slug: row.slug,
      startedAt: trackDateIso(row.startedAt),
      distanceKm: finiteOrNull(row.distanceKm) ?? 0,
      ascentM: finiteOrNull(row.ascentM) ?? 0,
      ...difficultyFieldsOf(row),
      coords,
      bbox: isValidBbox(bbox) ? bbox : null
    })
  }

  // Вершины рядом с треками видимой области: по ним на карте ставятся подписи
  const summits = listSummitsForTrackIds(tracks.map((track) => track.id))
  for (const track of tracks) track.summits = summits.get(track.id) ?? []

  return { tracks, total, lod, limit: cappedLimit }
}

// Упрощённая линия одного трека по его GPX-файлу; null — файла нет или он не разобрался
async function readOverview(track) {
  const file = gpxFilePath(track.gpxPath)
  if (!file) return null

  try {
    const gpx = await readFile(file, 'utf8')
    const built = buildTrackGeometry(gpx)

    return built.coords.length ? built : null
  } catch {
    // Файл потерялся или не читается: трек остаётся в списке обзора без линии
    return null
  }
}

// Обзор всех треков: метаданные плюс упрощённая линия и bbox для карты.
// Полные точки не отдаём — они нужны только выбранному треку.
// У треков прошлой версии линии нет: считаем её при первом запросе и складываем
// в базу, чтобы второй раз GPX уже не читать.
// onGeometryRebuilt вызывается после пересчёта линии: геометрия трека изменилась,
// поэтому фото, лежащие рядом, нужно привязать заново
export async function overview(userId, { onGeometryRebuilt } = {}) {
  const rows = db.select().from(tracksTable).where(eq(tracksTable.userId, userId)).all()
  const ownIds = rows.map((row) => row.id)
  const own = rows.map((row) => ({
    ...rowToTrack(row),
    ownerId: row.userId,
    ownerName: null,
    participationStatus: null
  }))
  // Участие в чужих треках: в 3D-обзоре они показываются рядом со своими,
  // поэтому строке нужен владелец — по нему докачиваются точки и открывается трек
  const shared = sharedTracksOf(userId, ownIds).map((track) => ({
    ...track,
    ownerName: track.ownerName ?? null
  }))
  const tracks = [...own, ...shared]
  const missing = tracks.filter((track) => !track.coords || !track.bbox)

  for (const track of missing) {
    const built = await readOverview(track)
    if (!built) continue

    track.coords = built.coords
    track.bbox = built.bbox

    // Обновляем только геометрию: остальные поля могли измениться параллельно
    db.update(tracksTable)
      .set({
        ...geometryColumns(built),
        updatedAt: new Date().toISOString()
      })
      .where(eq(tracksTable.id, track.id))
      .run()

    if (typeof onGeometryRebuilt === 'function') await onGeometryRebuilt(track.id)
  }

  const metas = sortTracksByDate(tracks).map((track) => {
    const meta = {
      id: track.id,
      name: track.name,
      slug: track.slug,
      startedAt: track.startedAt,
      distanceKm: track.distanceKm,
      ascentM: track.ascentM,
      ...difficultyFieldsOf(track),
      coords: track.coords ?? [],
      bbox: track.bbox,
      participationStatus: track.participationStatus ?? null,
      // Видимость нужна интерфейсу списка: заявку «Я там был» можно подать только
      // на публичный чужой трек, у приватного и скрытого кнопки нет
      visibility: normalizeTrackVisibility(track.visibility)
    }

    // Владелец — только у треков, где он не сам пользователь: свои строки
    // в обзоре остаются прежними
    if (track.ownerId !== userId) {
      meta.ownerId = track.ownerId
      meta.ownerName = track.ownerName
      meta.ownerUsername = track.ownerUsername ?? null
      meta.ownerProfileHidden = Boolean(track.ownerProfileHidden)
    }

    return meta
  })
  // Вершины рядом с треками: в 3D-обзоре они подписаны на карте так же, как в 2D
  const summits = listSummitsForTrackIds(metas.map((meta) => meta.id))

  return metas.map((meta) => ({ ...meta, summits: summits.get(meta.id) ?? [] }))
}

// Метаданные + исходный GPX; null, если трека нет (или файл потерялся).
// Чужой трек не отдаём: выборка всегда с условием по userId
export async function get(userId, trackId) {
  const row = db
    .select()
    .from(tracksTable)
    .where(and(eq(tracksTable.id, String(trackId ?? '')), eq(tracksTable.userId, userId)))
    .get()

  if (!row) return null

  const file = gpxFilePath(row.gpxPath)
  if (!file) return null

  try {
    const gpx = await readFile(file, 'utf8')

    return { meta: rowToTrack(row), gpx }
  } catch (error) {
    if (error?.code === 'ENOENT') return null

    throw error
  }
}

// Трек по одному id, без условия по владельцу: нужен заявкам на участие, где
// владелец проверяется уже после того, как трек найден. Возвращает и ownerId,
// которого нет в публичных метаданных
export function findTrackById(trackId) {
  const row = db
    .select()
    .from(tracksTable)
    .where(eq(tracksTable.id, String(trackId ?? '')))
    .get()

  return row ? { ...rowToTrack(row), ownerId: row.userId } : null
}

// Метаданные трека без чтения GPX: нужны там, где важны только владелец и
// видимость, а координаты не нужны. Так считает показы виджет: отдавать линию
// ради одного счётчика — лишняя работа с файлом на каждый показ
export function findTrackMeta(userId, trackId) {
  const row = db
    .select()
    .from(tracksTable)
    .where(and(eq(tracksTable.id, String(trackId ?? '')), eq(tracksTable.userId, userId)))
    .get()

  return row ? rowToTrack(row) : null
}

// Владелец трека по его id: ссылка на трек (?track=<id>) владельца не несёт, а
// открыть её может и гость, и вошедший под другим аккаунтом. Поэтому у трека
// спрашивают владельца, чтобы дальше показать его треки по открытому ?user=<id>.
// Единственная выборка без условия по userId: отдаём только самого пользователя
export function findTrackOwner(trackId) {
  const row = db
    .select({ userId: tracksTable.userId })
    .from(tracksTable)
    .where(eq(tracksTable.id, String(trackId ?? '')))
    .get()

  return row ? findUserById(row.userId) : null
}

// Сохраняем исходный GPX и метаданные; id и даты генерирует сервер.
// metrics приходят из computeTrackMetrics, date — { startedAt, dateSource } из
// discoverStartDate: клиент их не считает
export async function save(
  userId,
  {
    name,
    gpx,
    metrics,
    date,
    description = null,
    visibility,
    keepDate = false,
    // Ручной трек из редактора вершины не пересчитывает: он состоит из кликов,
    // а «рядом с линией» из пары точек — ещё не прохождение (manual.post.js)
    recalculateSummits = true
  } = {}
) {
  if (typeof gpx !== 'string' || !gpx.length) {
    throw createError({ statusCode: 400, message: 'Пустой файл трека' })
  }

  if (Buffer.byteLength(gpx, 'utf8') > MAX_GPX_BYTES) {
    throw createError({
      statusCode: 413,
      message: `Файл трека больше ${MAX_GPX_BYTES / (1024 * 1024)} МБ`
    })
  }

  const id = randomUUID()
  const uploadedAt = new Date().toISOString()
  // Дата похода: найденная в GPX или выбранная в форме. Если даты не нашлось нигде,
  // это момент загрузки — ровно тот же, что и в uploadedAt. keepDate нужен при
  // разделении трека: части наследуют дату исходного трека, даже если она upload
  const startedAt =
    !keepDate && date?.dateSource === DATE_SOURCE_UPLOAD
      ? uploadedAt
      : (trackDateIso(date?.startedAt) ?? uploadedAt)

  // Упрощённая линия, LOD-версии и bbox для обзора всех треков: считаем один раз
  // при загрузке, чтобы карта не разбирала GPX заново на каждый запрос
  const geometry = geometryFieldsFromGpx(gpx)
  const difficulty = difficultyColumnsFromGpx(gpx)
  const trackName = normalizeName(name)

  const track = {
    id,
    userId,
    name: trackName,
    slug: uniqueTrackSlug(trackSlugBaseFromName(trackName)),
    description: normalizeDescription(description),
    visibility: normalizeTrackVisibility(visibility ?? TRACK_PUBLIC),
    // Дата похода и её источник; без даты в GPX это дата загрузки
    startedAt,
    dateSource: isTrackDateSource(date?.dateSource) ? date.dateSource : DATE_SOURCE_UPLOAD,
    distanceKm: normalizeDistance(metrics?.distanceKm),
    ascentM: normalizeWhole(metrics?.ascentM),
    descentM: normalizeWhole(metrics?.descentM),
    movingTimeMin: normalizeWhole(metrics?.movingTimeMin),
    kcal: normalizeKcal(metrics?.kcal),
    kcalActive: normalizeKcal(metrics?.kcalActive),
    timeEstimated: metrics?.timeEstimated === true,
    ...badgeMetaColumnsFromGpx(gpx),
    ...geometry,
    ...difficulty,
    gpxPath: gpxRelativePath(userId, id),
    uploadedAt,
    createdAt: uploadedAt,
    updatedAt: uploadedAt
  }

  // GPX пишем до вставки строки: если вставка не пройдёт, файл удалим ниже.
  // Обратный порядок оставил бы в списке трек без файла — «фантом»
  const file = gpxFilePath(track.gpxPath)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, gpx, { mode: 0o600 })

  try {
    db.insert(tracksTable).values(track).run()
  } catch (error) {
    await rm(file, { force: true })

    throw error
  }

  safeRecalculateUserBadges(userId, { trackId: id })
  // Вершины рядом с треком ищутся в фоне после загрузки: Overpass отвечает
  // секундами, поэтому ответ загрузки его не ждёт
  if (recalculateSummits) scheduleTrackSummits(id)

  // Наружу — те же поля, что и в списке треков: служебные coords/bbox/gpxPath
  // клиенту не нужны, а путь к файлу в ответе API — лишнее
  return toPublicMeta(rowToTrack(track))
}


// Переименование своего трека: меняется только строка в базе, GPX и все метрики
// остаются прежними. null — если такого трека у пользователя нет
export async function updateName(userId, trackId, name) {
  const nextName = normalizeName(name)
  const row = db
    .select()
    .from(tracksTable)
    .where(and(eq(tracksTable.id, String(trackId ?? '')), eq(tracksTable.userId, userId)))
    .get()

  if (!row) return null

  // Адрес трека следует за названием: старый slug остаётся в истории и отдаёт
  // 301 на новый, а прежний адрес нельзя занять другому треку
  const nextSlug = uniqueTrackSlug(trackSlugBaseFromName(nextName), row.id)

  if (row.slug && row.slug !== nextSlug) {
    dropTrackSlugHistory(row.id, nextSlug)
    saveTrackSlugHistory(row.id, row.slug)
  }

  const updated = db
    .update(tracksTable)
    .set({ name: nextName, slug: nextSlug, updatedAt: new Date().toISOString() })
    .where(and(eq(tracksTable.id, row.id), eq(tracksTable.userId, userId)))
    .returning()
    .get()

  if (updated) {
    clearProfileCache()
    clearCompanionsCache()
  }

  return updated ? toPublicMeta(rowToTrack(updated)) : null
}

// Свой адрес трека: проверяем формат и занятость, прежний slug уходит в историю
export async function updateSlug(userId, trackId, slugValue) {
  const slug = String(slugValue ?? '').trim().toLowerCase()
  const error = validateTrackSlug(slug)

  if (error) throw createError({ statusCode: 400, message: error })

  const row = db
    .select()
    .from(tracksTable)
    .where(and(eq(tracksTable.id, String(trackId ?? '')), eq(tracksTable.userId, userId)))
    .get()

  if (!row) return null
  if (row.slug === slug) return toPublicMeta(rowToTrack(row))
  if (isTrackSlugTaken(slug, row.id)) {
    throw createError({ statusCode: 409, message: 'Такой адрес трека уже занят' })
  }

  dropTrackSlugHistory(row.id, slug)
  if (row.slug) saveTrackSlugHistory(row.id, row.slug)

  const updated = db
    .update(tracksTable)
    .set({ slug, updatedAt: new Date().toISOString() })
    .where(and(eq(tracksTable.id, row.id), eq(tracksTable.userId, userId)))
    .returning()
    .get()

  if (updated) {
    clearProfileCache()
    clearCompanionsCache()
  }

  return updated ? toPublicMeta(rowToTrack(updated)) : null
}

// Описание трека для публичной страницы: пустая строка очищает текст
export async function updateDescription(userId, trackId, description) {
  const nextDescription = normalizeDescription(description)
  const updated = db
    .update(tracksTable)
    .set({ description: nextDescription, updatedAt: new Date().toISOString() })
    .where(and(eq(tracksTable.id, String(trackId ?? '')), eq(tracksTable.userId, userId)))
    .returning()
    .get()

  if (updated) clearProfileCache()

  return updated ? toPublicMeta(rowToTrack(updated)) : null
}

// Видимость своего трека: public — можно встраивать в виджеты, private — нельзя,
// hidden — ещё и не находится поиском у других пользователей.
// Неизвестное значение не принимаем: иначе в базе окажется что попало
export async function updateVisibility(userId, trackId, visibility) {
  if (!isTrackVisibility(visibility)) {
    throw createError({ statusCode: 400, message: 'Неизвестная видимость трека' })
  }

  const updated = db
    .update(tracksTable)
    .set({ visibility, updatedAt: new Date().toISOString() })
    .where(and(eq(tracksTable.id, String(trackId ?? '')), eq(tracksTable.userId, userId)))
    .returning()
    .get()
  if (updated) {
    clearProfileCache()
    clearCompanionsCache()
  }

  return updated ? toPublicMeta(rowToTrack(updated)) : null
}

// Главное фото обложки: null — обложка автоматически (первое фото трека).
// Фото должно принадлежать этому же треку и пользователю: чужой снимок или
// фото из другого трека не принимаем
export async function updateCoverPhoto(userId, trackId, coverPhotoId) {
  const id = String(trackId ?? '')
  const row = db
    .select({ id: tracksTable.id })
    .from(tracksTable)
    .where(and(eq(tracksTable.id, id), eq(tracksTable.userId, userId)))
    .get()

  if (!row) return null

  let nextCoverPhotoId = null

  if (coverPhotoId !== null && coverPhotoId !== undefined && coverPhotoId !== '') {
    const photoId = String(coverPhotoId)
    const photo = db
      .select({ id: photosTable.id })
      .from(photosTable)
      .where(
        and(
          eq(photosTable.id, photoId),
          eq(photosTable.userId, userId),
          eq(photosTable.trackId, id)
        )
      )
      .get()

    if (!photo) {
      throw createError({ statusCode: 400, message: 'Фото не привязано к этому треку' })
    }

    nextCoverPhotoId = photo.id
  }

  const updated = db
    .update(tracksTable)
    .set({ coverPhotoId: nextCoverPhotoId, updatedAt: new Date().toISOString() })
    .where(and(eq(tracksTable.id, id), eq(tracksTable.userId, userId)))
    .returning()
    .get()

  if (updated) clearProfileCache()

  return updated ? toPublicMeta(rowToTrack(updated)) : null
}

// Геометрия одного трека для виджета: метаданные плюс упрощённая линия и bbox.
// У треков прошлой версии линии нет — считаем её по GPX и записываем в базу,
// чтобы следующий показ виджета обошёлся без чтения файла
export async function trackGeometry(userId, trackId) {
  const row = db
    .select()
    .from(tracksTable)
    .where(and(eq(tracksTable.id, String(trackId ?? '')), eq(tracksTable.userId, userId)))
    .get()

  if (!row) return null

  const track = rowToTrack(row)

  if (track.coords && track.bbox) {
    return { track: toPublicMeta(track), coords: track.coords, bbox: track.bbox }
  }

  const built = await readOverview(track)

  if (!built) return { track: toPublicMeta(track), coords: [], bbox: null }

  db.update(tracksTable)
    .set({
      ...geometryColumns(built),
      updatedAt: new Date().toISOString()
    })
    .where(and(eq(tracksTable.id, track.id), eq(tracksTable.userId, userId)))
    .run()

  return {
    track: toPublicMeta({ ...track, coords: built.coords, bbox: built.bbox }),
    coords: built.coords,
    bbox: built.bbox
  }
}



// Метрики и геометрия обзора по новому GPX — те же поля, что считаются при загрузке.
// Редактор меняет точки, поэтому карточка трека и линия на карте обзора должны
// пересчитаться, а не остаться от прежней версии
function metricsFields(gpx, weightKg) {
  const metrics = computeTrackMetrics(gpx, weightKg)

  return {
    distanceKm: normalizeDistance(metrics.distanceKm),
    ascentM: normalizeWhole(metrics.ascentM),
    descentM: normalizeWhole(metrics.descentM),
    movingTimeMin: normalizeWhole(metrics.movingTimeMin),
    kcal: normalizeKcal(metrics.kcal),
    kcalActive: normalizeKcal(metrics.kcalActive),
    timeEstimated: metrics.timeEstimated === true,
    ...geometryFieldsFromGpx(gpx),
    ...difficultyColumnsFromGpx(gpx),
    ...badgeMetaColumnsFromGpx(gpx)
  }
}

// Пишем GPX через временный файл: оборванная запись не должна оставить трек
// с половиной точек — переименование в пределах каталога атомарно
async function writeGpxAtomic(file, gpx) {
  const tempFile = `${file}.saving`
  await writeFile(tempFile, gpx, { mode: 0o600 })

  try {
    await rename(tempFile, file)
  } catch (error) {
    await rm(tempFile, { force: true })
    throw error
  }
}

// Служебные поля обратного пути: при правке точек владельцем обратный путь
// перестаёт быть актуальным, а резервная копия GPX больше не нужна
const REVERSE_CLEARED_FIELDS = {
  reverseAppendedAt: null,
  reverseAppendedBy: null,
  reverseBackupGpxPath: null
}

async function removeReverseBackupFile(row) {
  const reverseFile = gpxFilePath(row.reverseBackupGpxPath)
  if (reverseFile) await rm(reverseFile, { force: true }).catch(() => {})
}

// Строка трека по одному id, без привязки к владельцу: админские действия
function findTrackRow(trackId) {
  return db
    .select()
    .from(tracksTable)
    .where(eq(tracksTable.id, String(trackId ?? '')))
    .get()
}

async function readTrackGpx(row) {
  const file = gpxFilePath(row.gpxPath)
  if (!file) throw createError({ statusCode: 404, message: 'Файл трека не найден' })

  try {
    return { file, gpx: await readFile(file, 'utf8') }
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw createError({ statusCode: 404, message: 'Файл трека не найден' })
    }

    throw error
  }
}

// Сохранение отредактированных точек своего трека: GPX пересобирается целиком,
// метрики, bbox и упрощённая линия считаются заново. Оригинал GPX сохраняем рядом
// при первой правке (<id>.original.gpx) — из него работает «вернуть исходный трек».
// options.name (первая часть при разделении) заодно переименовывает трек и
// переводит его slug в историю. Возвращаем метаданные и новый GPX
export async function updatePoints(userId, trackId, segments, options = {}) {
  const row = db
    .select()
    .from(tracksTable)
    .where(and(eq(tracksTable.id, String(trackId ?? '')), eq(tracksTable.userId, userId)))
    .get()

  if (!row) throw createError({ statusCode: 404, message: 'Трек не найден' })

  const nextName = options?.name ? normalizeName(options.name) : row.name
  const nameChanged = nextName !== row.name
  const nextSlug = nameChanged
    ? uniqueTrackSlug(trackSlugBaseFromName(nextName), row.id)
    : row.slug

  const file = gpxFilePath(row.gpxPath)
  if (!file) throw createError({ statusCode: 404, message: 'Файл трека не найден' })

  let previousGpx

  try {
    previousGpx = await readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw createError({ statusCode: 404, message: 'Файл трека не найден' })
    }

    throw error
  }

  const gpx = formatGpxFromTrackSegments(segments, nextName)

  if (Buffer.byteLength(gpx, 'utf8') > MAX_GPX_BYTES) {
    throw createError({
      statusCode: 413,
      message: `Файл трека больше ${MAX_GPX_BYTES / (1024 * 1024)} МБ`
    })
  }

  const editedAt = new Date().toISOString()
  const weightKg = profileWeightKg(findUserById(userId)?.weightKg ?? null)
  // Оригинал сохраняем один раз: повторные правки не затирают самую первую версию
  const originalFile = row.originalGpxPath
    ? null
    : join(dirname(file), `${row.id}.original.gpx`)
  const originalPath = row.originalGpxPath
    ?? (originalFile ? relative(process.cwd(), originalFile) : null)

  if (originalFile) await writeFile(originalFile, previousGpx, { mode: 0o600 })

  let updated

  try {
    await writeGpxAtomic(file, gpx)

    updated = db.transaction((tx) =>
      tx
        .update(tracksTable)
        .set({
          ...(nameChanged ? { name: nextName, slug: nextSlug } : {}),
          ...metricsFields(gpx, weightKg),
          originalGpxPath: originalPath,
          pointsEditedAt: editedAt,
          ...REVERSE_CLEARED_FIELDS,
          updatedAt: editedAt
        })
        .where(and(eq(tracksTable.id, row.id), eq(tracksTable.userId, userId)))
        .returning()
        .get()
    )

    if (!updated) throw createError({ statusCode: 404, message: 'Трек не найден' })
  } catch (error) {
    // Файл вернулся к прежнему виду: в базе остался старый трек, и он должен
    // открываться как раньше. Оригинал, записанный в этой попытке, не нужен
    await writeFile(file, previousGpx, { mode: 0o600 }).catch(() => {})
    if (originalFile) await rm(originalFile, { force: true }).catch(() => {})

    throw error
  }

  if (nameChanged) {
    try {
      if (row.slug && row.slug !== nextSlug) {
        dropTrackSlugHistory(row.id, nextSlug)
        saveTrackSlugHistory(row.id, row.slug)
      }
    } catch (error) {
      console.error(
        '[tracks] Не удалось сохранить историю slug после разделения:',
        error instanceof Error ? error.message : String(error)
      )
    }

    clearProfileCache()
    clearCompanionsCache()
  }

  // Точки заменили целиком — прежний обратный путь и его копия больше не нужны
  await removeReverseBackupFile(row)
  refreshBadgesForTrack(updated.id, updated.userId, { trackIdForAward: updated.id })
  // Линия трека изменилась — вершины рядом пересчитываются заново
  scheduleTrackSummits(updated.id)

  return { meta: toPublicMeta(rowToTrack(updated)), gpx }
}

// «Вернуть исходный трек»: заменяем точки сохранённым оригиналом и пересчитываем
// метрики. Сам оригинал оставляем — вернуться к нему можно ещё раз
export async function restoreOriginalPoints(userId, trackId) {
  const row = db
    .select()
    .from(tracksTable)
    .where(and(eq(tracksTable.id, String(trackId ?? '')), eq(tracksTable.userId, userId)))
    .get()

  if (!row) throw createError({ statusCode: 404, message: 'Трек не найден' })

  if (!row.originalGpxPath) {
    throw createError({ statusCode: 400, message: 'Исходная версия трека не сохранена' })
  }

  const file = gpxFilePath(row.gpxPath)
  const originalFile = gpxFilePath(row.originalGpxPath)

  if (!file || !originalFile) {
    throw createError({ statusCode: 404, message: 'Файл исходной версии трека не найден' })
  }

  let gpx

  try {
    gpx = await readFile(originalFile, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw createError({ statusCode: 404, message: 'Файл исходной версии трека не найден' })
    }

    throw error
  }

  const previousGpx = await readFile(file, 'utf8').catch(() => null)
  const restoredAt = new Date().toISOString()
  const weightKg = profileWeightKg(findUserById(userId)?.weightKg ?? null)

  try {
    await writeGpxAtomic(file, gpx)

    const updated = db.transaction((tx) =>
      tx
        .update(tracksTable)
        .set({
          ...metricsFields(gpx, weightKg),
          pointsEditedAt: null,
          ...REVERSE_CLEARED_FIELDS,
          updatedAt: restoredAt
        })
        .where(and(eq(tracksTable.id, row.id), eq(tracksTable.userId, userId)))
        .returning()
        .get()
    )

    if (!updated) throw createError({ statusCode: 404, message: 'Трек не найден' })

    // Трек вернулся к оригиналу — обратный путь и его копия больше не нужны
    await removeReverseBackupFile(row)
    refreshBadgesForTrack(updated.id, updated.userId, { trackIdForAward: updated.id })
    // Точки снова исходные — вершины рядом пересчитываются заново
    scheduleTrackSummits(updated.id)

    return { meta: toPublicMeta(rowToTrack(updated)), gpx }
  } catch (error) {
    if (previousGpx !== null) await writeFile(file, previousGpx, { mode: 0o600 }).catch(() => {})

    throw error
  }
}

// «Добавить обратный путь» (только админ): трек дополняется своими же точками в
// обратном порядке — маршрут «туда и обратно». GPX пересобирается целиком,
// метрики, геометрия обзора и сложность считаются заново по новому файлу.
// Прежний GPX сохраняем рядом (<id>.reverse.gpx), чтобы действие можно отменить
export async function appendReversePath(trackId, adminUserId = null) {
  const row = findTrackRow(trackId)
  if (!row) throw createError({ statusCode: 404, message: 'Трек не найден' })

  if (row.reverseAppendedAt) {
    throw createError({ statusCode: 409, message: 'Обратный путь уже добавлен' })
  }

  const { file, gpx: previousGpx } = await readTrackGpx(row)
  const reversed = appendReverseSegments(formatEditorSegments(parseGpxTrack(previousGpx)))

  if (!reversed) {
    throw createError({ statusCode: 422, message: 'В треке недостаточно точек для обратного пути' })
  }

  const gpx = formatGpxFromTrackSegments(reversed.segments, row.name)

  if (Buffer.byteLength(gpx, 'utf8') > MAX_GPX_BYTES) {
    throw createError({
      statusCode: 413,
      message: `Файл трека больше ${MAX_GPX_BYTES / (1024 * 1024)} МБ`
    })
  }

  const backupFile = join(dirname(file), `${row.id}.reverse.gpx`)
  const backupPath = relative(process.cwd(), backupFile)
  const weightKg = profileWeightKg(findUserById(row.userId)?.weightKg ?? null)
  const appendedAt = new Date().toISOString()

  await writeFile(backupFile, previousGpx, { mode: 0o600 })

  try {
    await writeGpxAtomic(file, gpx)

    const updated = db.transaction((tx) =>
      tx
        .update(tracksTable)
        .set({
          ...metricsFields(gpx, weightKg),
          reverseAppendedAt: appendedAt,
          reverseAppendedBy: adminUserId ? String(adminUserId) : null,
          reverseBackupGpxPath: backupPath,
          updatedAt: appendedAt
        })
        .where(eq(tracksTable.id, row.id))
        .returning()
        .get()
    )

    if (!updated) throw createError({ statusCode: 404, message: 'Трек не найден' })

    clearProfileCache()
    clearCompanionsCache()
    refreshBadgesForTrack(updated.id, updated.userId, { trackIdForAward: updated.id })

    return { meta: toPublicMeta(rowToTrack(updated)), ownerId: updated.userId, gpx }
  } catch (error) {
    await writeFile(file, previousGpx, { mode: 0o600 }).catch(() => {})
    await rm(backupFile, { force: true }).catch(() => {})

    throw error
  }
}

// «Убрать обратный путь»: возвращаем GPX из резервной копии и пересчитываем
// метрики, геометрию обзора и сложность. Копия после возврата не нужна
export async function removeReversePath(trackId) {
  const row = findTrackRow(trackId)
  if (!row) throw createError({ statusCode: 404, message: 'Трек не найден' })

  if (!row.reverseAppendedAt) {
    throw createError({ statusCode: 409, message: 'Обратный путь не добавлен' })
  }

  const file = gpxFilePath(row.gpxPath)
  const backupFile = gpxFilePath(row.reverseBackupGpxPath)

  if (!file || !backupFile) {
    throw createError({ statusCode: 404, message: 'Файл исходной версии трека не найден' })
  }

  let gpx

  try {
    gpx = await readFile(backupFile, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw createError({ statusCode: 404, message: 'Файл исходной версии трека не найден' })
    }

    throw error
  }

  const previousGpx = await readFile(file, 'utf8').catch(() => null)
  const weightKg = profileWeightKg(findUserById(row.userId)?.weightKg ?? null)
  const restoredAt = new Date().toISOString()

  try {
    await writeGpxAtomic(file, gpx)

    const updated = db.transaction((tx) =>
      tx
        .update(tracksTable)
        .set({
          ...metricsFields(gpx, weightKg),
          ...REVERSE_CLEARED_FIELDS,
          updatedAt: restoredAt
        })
        .where(eq(tracksTable.id, row.id))
        .returning()
        .get()
    )

    if (!updated) throw createError({ statusCode: 404, message: 'Трек не найден' })

    await rm(backupFile, { force: true }).catch(() => {})
    clearProfileCache()
    clearCompanionsCache()
    refreshBadgesForTrack(updated.id, updated.userId, { trackIdForAward: updated.id })

    return { meta: toPublicMeta(rowToTrack(updated)), ownerId: updated.userId, gpx }
  } catch (error) {
    if (previousGpx !== null) await writeFile(file, previousGpx, { mode: 0o600 }).catch(() => {})

    throw error
  }
}

// Удаляем трек: false, если такого трека у пользователя нет.
// Сначала строка в базе, потом файл: осиротевший .gpx безвреден, «фантом» в списке — нет
export async function remove(userId, trackId) {
  const row = db
    .select()
    .from(tracksTable)
    .where(and(eq(tracksTable.id, String(trackId ?? '')), eq(tracksTable.userId, userId)))
    .get()

  if (!row) return false

  const badgeAudience = badgeAudienceUserIds(row.id, userId)
  db.delete(tracksTable)
    .where(and(eq(tracksTable.id, row.id), eq(tracksTable.userId, userId)))
    .run()
  clearProfileCache()
  clearCompanionsCache()
  refreshBadgesForUsers(badgeAudience)

  // Виджеты, собранные под этот трек, остаются: без трека кабинет попросит
  // выбрать другой, а ключ и домены клиента при этом не теряются
  detachWidgetTrack(row.id)

  const file = gpxFilePath(row.gpxPath)
  if (file) await rm(file, { force: true })

  // Сохранённый оригинал удалённого трека не нужен — файл без строки в базе
  // иначе остался бы навсегда
  const originalFile = gpxFilePath(row.originalGpxPath)
  if (originalFile) await rm(originalFile, { force: true })

  // Резервная копия обратного пути тоже больше не нужна
  await removeReverseBackupFile(row)

  return true
}

