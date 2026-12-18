import { randomUUID } from 'node:crypto'
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { useRuntimeConfig } from '#imports'
import { BBOX_PHOTOS_LIMIT } from '#shared/utils/trackView'
import { db, photoGroups, photos, type Photo, type PhotoGroup } from './db'
import { bboxOfCoords, parseBbox } from './photoGeo'

// Слой работы с фотографиями в базе: строки таблиц, публичные поля для API,
// настройки автопривязки и пересчёт групп. Файлы лежат в S3 — здесь только ключи.

export const PHOTO_LIMITS = {
  // Столько файлов принимает один запрос загрузки
  maxFiles: 20,
  maxFileBytes: 10 * 1024 * 1024,
  maxCaptionLength: 200,
  maxGroupNameLength: 120
}

export type PhotoSettings = {
  trackRadiusM: number
  groupRadiusM: number
  groupMinSize: number
  groupMaxGapHours: number
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const number = Number(value)

  if (!Number.isFinite(number)) return fallback

  return Math.min(max, Math.max(min, number))
}

function envNumber(name: string): number | undefined {
  const raw = process.env[name]
  if (typeof raw !== 'string' || !raw.trim()) return undefined

  const number = Number(raw)

  return Number.isFinite(number) ? number : undefined
}

// Настройки автопривязки: значения по умолчанию — в nuxt.config.ts (runtimeConfig),
// их можно переопределить переменными окружения PHOTO_* или NUXT_PHOTOS_*
export function photoSettings(): PhotoSettings {
  let config: Partial<PhotoSettings> = {}

  try {
    config = (useRuntimeConfig().photos ?? {}) as Partial<PhotoSettings>
  } catch {
    config = {}
  }

  return {
    trackRadiusM: clampNumber(envNumber('PHOTO_TRACK_RADIUS_M') ?? config.trackRadiusM, 150, 1, 5000),
    groupRadiusM: clampNumber(envNumber('PHOTO_GROUP_RADIUS_M') ?? config.groupRadiusM, 500, 1, 20000),
    groupMinSize: Math.round(clampNumber(envNumber('PHOTO_GROUP_MIN_SIZE') ?? config.groupMinSize, 3, 2, 50)),
    groupMaxGapHours: clampNumber(envNumber('PHOTO_GROUP_MAX_GAP_HOURS') ?? config.groupMaxGapHours, 12, 1, 720)
  }
}

// Ключи объектов: имя генерирует сервер (uuid), оригинальное имя файла в ключ
// не попадает — иначе пользовательские строки оказались бы в путях бакета
export function photoObjectKeys(userId: string, id: string) {
  return {
    photoKey: `photos/${userId}/${id}.jpg`,
    thumbKey: `photos/${userId}/${id}-thumb.webp`
  }
}

// Публичные поля фото: ключи объектов наружу не отдаём, только ссылки на варианты
export function publicPhoto(row: Photo) {
  return {
    id: row.id,
    lat: row.lat ?? null,
    lng: row.lng ?? null,
    takenAt: row.takenAt ?? null,
    trackId: row.trackId ?? null,
    groupId: row.groupId ?? null,
    positionSource: row.positionSource,
    caption: row.caption ?? null,
    createdAt: row.createdAt,
    thumbUrl: `/api/photos/${row.id}/thumb`,
    photoUrl: `/api/photos/${row.id}/large`
  }
}

export function publicGroup(row: PhotoGroup, photosCount: number, coverPhotoId: string | null) {
  return {
    id: row.id,
    name: row.name,
    centerLat: row.centerLat ?? null,
    centerLng: row.centerLng ?? null,
    bbox: parseBbox(row.bbox),
    startedAt: row.startedAt ?? null,
    endedAt: row.endedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    photosCount,
    coverPhotoId,
    coverThumbUrl: coverPhotoId ? `/api/photos/${coverPhotoId}/thumb` : null
  }
}

export function findPhoto(userId: string, photoId: string): Photo | null {
  return (
    db
      .select()
      .from(photos)
      .where(and(eq(photos.id, String(photoId ?? '')), eq(photos.userId, userId)))
      .get() ?? null
  )
}

// Фото по id без условия на владельца: снимки чужого пользователя показываются на
// карте рядом с его треками (треки тоже видны всем, даже без входа). Правка и
// удаление по-прежнему идут через findPhoto — то есть только у владельца
export function findVisiblePhoto(photoId: string): Photo | null {
  return db.select().from(photos).where(eq(photos.id, String(photoId ?? ''))).get() ?? null
}

// Фото видимых треков для обзора «все треки»: только снимки с координатами —
// остальные на карте не поставить. Список ограничен, чтобы общий план не тащил
// тысячи маркеров, а порядок постоянный: ответ стабильно кешируется по ETag
export function photosForTracks(trackIds: string[], limit = BBOX_PHOTOS_LIMIT) {
  const ids = (Array.isArray(trackIds) ? trackIds : []).filter(
    (id): id is string => typeof id === 'string' && id.length > 0
  )

  if (!ids.length) return []

  const max = Math.max(1, Math.trunc(Number(limit)) || BBOX_PHOTOS_LIMIT)
  const rows = db
    .select()
    .from(photos)
    .where(and(inArray(photos.trackId, ids), isNotNull(photos.lat), isNotNull(photos.lng)))
    .orderBy(desc(photos.takenAt), desc(photos.createdAt), photos.id)
    .limit(max)
    .all()

  return rows.map(publicPhoto)
}

// Фото одного трека для публичной страницы: только снимки владельца трека,
// чтобы в карточку не попали чужие файлы. Без координат тоже нужны — они
// показываются в галерее, а на 3D-карте просто не ставятся
export function listTrackPhotos(trackId: string, ownerId: string, limit = 60) {
  const id = String(trackId ?? '')
  const owner = String(ownerId ?? '')
  if (!id || !owner) return []

  const max = Math.max(1, Math.trunc(Number(limit)) || 60)

  return db
    .select()
    .from(photos)
    .where(and(eq(photos.trackId, id), eq(photos.userId, owner)))
    .orderBy(desc(photos.takenAt), desc(photos.createdAt), photos.id)
    .limit(max)
    .all()
    .map(publicPhoto)
}

export function findGroup(userId: string, groupId: string): PhotoGroup | null {
  return (
    db
      .select()
      .from(photoGroups)
      .where(and(eq(photoGroups.id, String(groupId ?? '')), eq(photoGroups.userId, userId)))
      .get() ?? null
  )
}

// «Все фото» идут от новых к старым по дате съёмки, а снимки без EXIF-даты — в
// конце, по времени загрузки: даты съёмки у них нет, и ставить их выше снятых
// позже снимков было бы неверно. Даты хранятся в ISO (UTC), поэтому в SQLite
// сравниваются как строки; второй ключ — время загрузки, чтобы снимки с
// одинаковой датой съёмки не прыгали при перечитывании
export function listPhotoRows(userId: string): Photo[] {
  return db
    .select()
    .from(photos)
    .where(eq(photos.userId, userId))
    .orderBy(
      sql`case when ${photos.takenAt} is null then 1 else 0 end`,
      sql`coalesce(${photos.takenAt}, ${photos.createdAt}) desc`,
      desc(photos.createdAt)
    )
    .all()
}

export function listGroupRows(userId: string): PhotoGroup[] {
  return db
    .select()
    .from(photoGroups)
    .where(eq(photoGroups.userId, userId))
    .orderBy(desc(photoGroups.updatedAt))
    .all()
}

// Данные для страницы «Фото» и карт: фото пользователя и его группы
export function photoPayload(userId: string) {
  const rows = listPhotoRows(userId)
  const groups = listGroupRows(userId)
  const counters = new Map<string, { count: number; coverId: string }>()

  for (const row of rows) {
    if (!row.groupId) continue

    const current = counters.get(row.groupId)
    if (current) current.count += 1
    else counters.set(row.groupId, { count: 1, coverId: row.id })
  }

  return {
    photos: rows.map(publicPhoto),
    groups: groups.map((group) => {
      const stats = counters.get(group.id)

      return publicGroup(group, stats?.count ?? 0, stats?.coverId ?? null)
    })
  }
}

export function insertPhotoRow(values: {
  id: string
  userId: string
  photoKey: string
  thumbKey: string
  lat: number | null
  lng: number | null
  takenAt: string | null
  positionSource: string
  caption: string | null
}): Photo {
  const row: Photo = {
    ...values,
    trackId: null,
    groupId: null,
    createdAt: new Date().toISOString()
  }

  db.insert(photos).values(row).run()

  return row
}

export function deletePhotoRow(userId: string, photoId: string): void {
  db.delete(photos).where(and(eq(photos.id, photoId), eq(photos.userId, userId))).run()
}

// Дата для названия группы: «Фото от 14 августа 2026» — без «г.» и без времени
const GROUP_DATE_FORMAT = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' })

export function formatPhotoDate(value: string | null | undefined): string {
  const date = new Date(value ?? Date.now())
  if (Number.isNaN(date.getTime())) return ''

  return GROUP_DATE_FORMAT.formatToParts(date)
    .filter((part) => part.type !== 'literal')
    .map((part) => part.value)
    .join(' ')
}

export function defaultGroupName(dateIso?: string | null): string {
  const text = formatPhotoDate(dateIso)

  return (text ? `Фото от ${text}` : 'Фото').slice(0, PHOTO_LIMITS.maxGroupNameLength)
}

export function insertGroupRow(userId: string, name: string, dateIso?: string | null): PhotoGroup {
  const now = new Date().toISOString()
  const row: PhotoGroup = {
    id: randomUUID(),
    userId,
    name: String(name || defaultGroupName(dateIso)).slice(0, PHOTO_LIMITS.maxGroupNameLength),
    centerLat: null,
    centerLng: null,
    bbox: null,
    startedAt: dateIso ?? null,
    endedAt: dateIso ?? null,
    createdAt: now,
    updatedAt: now
  }

  db.insert(photoGroups).values(row).run()

  return row
}

export function groupMemberRows(groupId: string): Photo[] {
  return db.select().from(photos).where(eq(photos.groupId, groupId)).all()
}

// Центр, bbox и интервал времени группы считаем по её фото. Пустая группа
// удаляется: она могла остаться после удаления или отвязки последнего снимка
export function recalculateGroup(groupId: string): PhotoGroup | null {
  const group = db.select().from(photoGroups).where(eq(photoGroups.id, groupId)).get()
  if (!group) return null

  const members = groupMemberRows(groupId)

  if (!members.length) {
    db.delete(photoGroups).where(eq(photoGroups.id, groupId)).run()

    return null
  }

  const coords = members
    .filter((member) => member.lat !== null && member.lng !== null)
    .map((member) => [member.lng as number, member.lat as number] as [number, number])
  const bbox = bboxOfCoords(coords)
  const centerLat = coords.length ? coords.reduce((sum, [, lat]) => sum + lat, 0) / coords.length : null
  const centerLng = coords.length ? coords.reduce((sum, [lng]) => sum + lng, 0) / coords.length : null

  const taken = members
    .map((member) => member.takenAt)
    .filter((value): value is string => Boolean(value))
    .sort()
  const created = members
    .map((member) => member.createdAt)
    .filter((value): value is string => Boolean(value))
    .sort()

  const next: PhotoGroup = {
    ...group,
    centerLat,
    centerLng,
    bbox: bbox ? JSON.stringify(bbox) : null,
    startedAt: taken[0] ?? created[0] ?? group.startedAt,
    endedAt: taken[taken.length - 1] ?? created[created.length - 1] ?? group.endedAt,
    updatedAt: new Date().toISOString()
  }

  db.update(photoGroups)
    .set({
      centerLat: next.centerLat,
      centerLng: next.centerLng,
      bbox: next.bbox,
      startedAt: next.startedAt,
      endedAt: next.endedAt,
      updatedAt: next.updatedAt
    })
    .where(eq(photoGroups.id, groupId))
    .run()

  return next
}

// Группа меньше минимального размера расформировывается: фото снова «ждут трек»,
// а группа удаляется. Возвращает true, если группа распалась
export function dissolveGroupIfSmall(groupId: string, minSize: number): boolean {
  const members = groupMemberRows(groupId)

  if (members.length >= minSize && members.length > 0) {
    recalculateGroup(groupId)

    return false
  }

  if (members.length) {
    db.update(photos)
      .set({ groupId: null })
      .where(eq(photos.groupId, groupId))
      .run()
  }

  db.delete(photoGroups).where(eq(photoGroups.id, groupId)).run()

  return true
}

// После привязки фото к треку группы пользователя могут «поредеть»: маленькие
// расформировываем, остальные пересчитываем
export function cleanupUserGroups(userId: string, minSize: number): void {
  for (const group of listGroupRows(userId)) {
    dissolveGroupIfSmall(group.id, minSize)
  }
}

export function unlinkGroup(groupId: string): void {
  db.update(photos).set({ groupId: null }).where(eq(photos.groupId, groupId)).run()
  db.delete(photoGroups).where(eq(photoGroups.id, groupId)).run()
}

