import { randomUUID } from 'node:crypto'
import { and, asc, eq, ne, sql } from 'drizzle-orm'
import {
  isReservedTrackSlug,
  normalizeTrackSlug,
  trackSlugBaseFromName,
  trackSlugCandidate,
  validateTrackSlug
} from '#shared/utils/trackSlug'
import { db, trackSlugHistory, tracks as tracksTable } from './db'

// Поиск и выдача уникальных slug треков. Живой slug хранится в tracks.slug,
// прежние — в track_slug_history: старый адрес навсегда ведёт 301 на текущий.
// Slug сравниваем через mt_lower: так совпадает поведение с username.

const TRACK_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function findTrackBySlug(slug) {
  const normalized = normalizeTrackSlug(slug)
  if (!normalized) return null

  return (
    db
      .select()
      .from(tracksTable)
      .where(sql`mt_lower(${tracksTable.slug}) = ${normalized}`)
      .get() ?? null
  )
}

export function findTrackBySlugHistory(slug) {
  const normalized = normalizeTrackSlug(slug)
  if (!normalized) return null

  const entry = db
    .select({ trackId: trackSlugHistory.trackId })
    .from(trackSlugHistory)
    .where(sql`mt_lower(${trackSlugHistory.slug}) = ${normalized}`)
    .get()

  if (!entry) return null

  return db.select().from(tracksTable).where(eq(tracksTable.id, entry.trackId)).get() ?? null
}

// Старые ссылки на карту вида /track/<uuid> тоже открывают страницу трека:
// адрес приводится к текущему slug через 301
export function findTrackByPublicId(value) {
  const id = String(value ?? '').trim()
  if (!TRACK_ID_RE.test(id)) return null

  return db.select().from(tracksTable).where(eq(tracksTable.id, id)).get() ?? null
}

export function isTrackSlugTaken(slug, excludeTrackId = null) {
  const normalized = normalizeTrackSlug(slug)
  if (!normalized) return false

  const takenTrack = db
    .select({ id: tracksTable.id })
    .from(tracksTable)
    .where(
      and(
        sql`mt_lower(${tracksTable.slug}) = ${normalized}`,
        excludeTrackId ? ne(tracksTable.id, excludeTrackId) : undefined
      )
    )
    .get()

  if (takenTrack) return true

  const takenHistory = db
    .select({ id: trackSlugHistory.id })
    .from(trackSlugHistory)
    .where(
      and(
        sql`mt_lower(${trackSlugHistory.slug}) = ${normalized}`,
        excludeTrackId ? ne(trackSlugHistory.trackId, excludeTrackId) : undefined
      )
    )
    .get()

  return Boolean(takenHistory)
}

// Свободный slug от заготовки: при конфликте добавляем -2, -3…, не выходя
// за максимальную длину
export function uniqueTrackSlug(baseValue, excludeTrackId = null) {
  const base = normalizeTrackSlug(baseValue) || 'pohod'

  for (let attempt = 1; attempt <= 10000; attempt += 1) {
    const candidate = trackSlugCandidate(base, attempt)

    if (!candidate || validateTrackSlug(candidate)) continue
    if (!isTrackSlugTaken(candidate, excludeTrackId)) return candidate
  }

  return `pohod-${randomUUID().slice(0, 8)}`
}

// Освобождаем старую запись истории, если трек возвращает себе прежний slug:
// живой адрес важнее старого псевдонима
export function dropTrackSlugHistory(trackId, slugValue) {
  const slug = normalizeTrackSlug(slugValue)
  if (!slug) return

  db.delete(trackSlugHistory)
    .where(and(eq(trackSlugHistory.slug, slug), eq(trackSlugHistory.trackId, trackId)))
    .run()
}

export function saveTrackSlugHistory(trackId, oldSlug) {
  const slug = normalizeTrackSlug(oldSlug)
  if (!slug || isReservedTrackSlug(slug) || validateTrackSlug(slug)) return false

  db.delete(trackSlugHistory)
    .where(and(eq(trackSlugHistory.slug, slug), eq(trackSlugHistory.trackId, trackId)))
    .run()

  db.insert(trackSlugHistory)
    .values({
      id: randomUUID(),
      trackId,
      slug,
      createdAt: new Date().toISOString()
    })
    .run()

  return true
}

// Назначаем slug старым трекам при старте сервера. Повторный запуск безопасен:
// корректные уникальные адреса остаются как есть
export function ensureTrackSlugs() {
  const rows = db.select().from(tracksTable).orderBy(asc(tracksTable.createdAt)).all()
  const historyRows = db.select({ slug: trackSlugHistory.slug }).from(trackSlugHistory).all()
  const used = new Set(historyRows.map((row) => normalizeTrackSlug(row.slug)).filter(Boolean))
  const pending = []

  for (const row of rows) {
    const current = String(row.slug ?? '')

    if (
      current &&
      normalizeTrackSlug(current) === current &&
      !validateTrackSlug(current) &&
      !used.has(current)
    ) {
      used.add(current)
      continue
    }

    pending.push(row)
  }

  for (const row of pending) {
    const base = trackSlugBaseFromName(row.name)
    let assigned = ''

    for (let attempt = 1; attempt <= 10000; attempt += 1) {
      const candidate = trackSlugCandidate(base, attempt)

      if (validateTrackSlug(candidate) || used.has(candidate)) continue

      assigned = candidate
      break
    }

    if (!assigned) assigned = `pohod-${row.id.slice(0, 8)}`

    db.update(tracksTable).set({ slug: assigned }).where(eq(tracksTable.id, row.id)).run()
    used.add(assigned)
  }

  return { updated: pending.length }
}
