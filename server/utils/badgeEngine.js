import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { and, eq } from 'drizzle-orm'
import {
  BADGE_DEFINITIONS,
  BADGE_TIERS,
  BADGE_TIER_KEYS,
  BADGE_TIME_ZONE,
  badgeAsset,
  badgeLocalParts,
  badgeMaxPoints,
  badgeProgress,
  badgeRankProgress,
  badgeTierPoints,
  badgeTitle,
  computeBadgeStats,
  formatBadgeValue,
  highestBadgeTierIndex
} from '#shared/utils/badges'
import { PARTICIPANT_APPROVED } from '#shared/utils/trackParticipants'
import { parseGpxTrack } from './gpxPoints.js'
import {
  db,
  trackParticipants as trackParticipantsTable,
  tracks as tracksTable,
  userBadgeProgress as progressTable,
  userBadges as badgesTable,
  userBadgeSeen as seenTable,
  users as usersTable
} from './db.ts'

// Движок значков: считает метрики по своим трекам и подтверждённым чужим
// походам, начисляет ступени (только новые, повторный пересчёт идемпотентен)
// и обновляет прогресс. Все правила и пороги — в shared/utils/badges.js.

const BADGE_META_VERSION = 1
const DAWN_START_HOUR = 3
const DAWN_END_HOUR = 6
const NIGHT_START_HOUR = 22
const NIGHT_END_HOUR = 5

// gpx_path в базе хранится относительно корня проекта (как в trackStorage),
// но старые записи и тесты могут держать абсолютный путь — поддерживаем оба
function badgeGpxFile(storedPath) {
  if (typeof storedPath !== 'string' || !storedPath) return null

  return isAbsolute(storedPath) ? storedPath : resolve(process.cwd(), storedPath)
}

// Признаки трека для значков: рассвет (03–06), ночь (22–05) и максимальная
// высота. Время точки без отметки времени не учитываем — обратный путь и
// нарисованные вручную треки не должны давать рассвет/ночь
export function badgeMetaColumnsFromGpx(gpx, { timeZone = BADGE_TIME_ZONE } = {}) {
  let hasDawn = false
  let hasNight = false
  let maxElevationM = null
  const segments = parseGpxTrack(gpx)

  for (const points of segments) {
    for (const point of points) {
      if (Number.isFinite(point.ele) && (maxElevationM === null || point.ele > maxElevationM)) {
        maxElevationM = point.ele
      }

      if (point.time === null || point.time === undefined) continue
      if (hasDawn && hasNight) continue

      const local = badgeLocalParts(point.time, timeZone)
      if (!local) continue

      if (local.hour >= DAWN_START_HOUR && local.hour < DAWN_END_HOUR) hasDawn = true
      if (local.hour >= NIGHT_START_HOUR || local.hour < NIGHT_END_HOUR) hasNight = true
    }
  }

  return {
    hasDawn,
    hasNight,
    badgeMaxElevationM: maxElevationM === null ? null : Math.round(maxElevationM * 10) / 10,
    badgeMetaVersion: BADGE_META_VERSION
  }
}

// Строки треков для значков: свои (включая скрытые) и чужие, где участие
// подтверждено. Ожидающие и отклонённые заявки в поход не идут
function loadBadgeTracks(userId) {
  const own = db
    .select()
    .from(tracksTable)
    .where(eq(tracksTable.userId, userId))
    .all()
  const joined = db
    .select({ track: tracksTable })
    .from(trackParticipantsTable)
    .innerJoin(tracksTable, eq(tracksTable.id, trackParticipantsTable.trackId))
    .where(
      and(
        eq(trackParticipantsTable.userId, userId),
        eq(trackParticipantsTable.status, PARTICIPANT_APPROVED)
      )
    )
    .all()

  const byId = new Map()
  for (const row of own) byId.set(row.id, row)
  for (const row of joined) {
    if (row.track && !byId.has(row.track.id)) byId.set(row.track.id, row.track)
  }

  return [...byId.values()]
}

function emptyCounters() {
  return {
    scannedGpx: 0,
    missingGpx: 0,
    missingDifficultyTracks: 0
  }
}

// Старые треки ещё не сканировали для значков: читаем GPX один раз и пишем
// признаки в базу, чтобы следующие пересчёты обходились без файла
function enrichTrackMeta(row, { timeZone, counters }) {
  if ((Number(row.badgeMetaVersion) || 0) >= BADGE_META_VERSION) return row

  let meta = {
    hasDawn: false,
    hasNight: false,
    badgeMaxElevationM: null,
    badgeMetaVersion: BADGE_META_VERSION
  }

  try {
    const file = badgeGpxFile(row.gpxPath)
    if (!file) throw Object.assign(new Error('no_gpx_path'), { code: 'ENOENT' })
    const gpx = readFileSync(file, 'utf8')
    meta = badgeMetaColumnsFromGpx(gpx, { timeZone })
    counters.scannedGpx += 1
  } catch (error) {
    if (error?.code === 'ENOENT') counters.missingGpx += 1
    else counters.scannedGpx += 1
  }

  db.update(tracksTable)
    .set(meta)
    .where(eq(tracksTable.id, row.id))
    .run()

  return { ...row, ...meta }
}

function safeTrackId(trackId) {
  if (!trackId) return null
  const id = String(trackId)
  const exists = db
    .select({ id: tracksTable.id })
    .from(tracksTable)
    .where(eq(tracksTable.id, id))
    .get()

  return exists ? id : null
}

function roundProgressValue(value) {
  return Math.round((Number(value) || 0) * 100) / 100
}

// Пересчёт значков одного пользователя. Уже полученные ступени не удаляем и не
// дублируем: возвращаем только новые, а прогресс всех значков обновляем.
// Синхронный: вызывается из синхронных мест (участники, админка) и из async
// хранения треков без изменения их сигнатур
export function recalculateUserBadges(userId, options = {}) {
  const {
    now = () => new Date().toISOString(),
    timeZone = BADGE_TIME_ZONE,
    trackId = null
  } = options

  if (!userId) {
    return {
      userId: null,
      stats: {},
      newBadges: [],
      tracks: 0,
      ...emptyCounters()
    }
  }

  const counters = emptyCounters()
  const rows = loadBadgeTracks(userId).map((row) => {
    if (row.difficultyStatus === null || row.difficultyStatus === undefined) {
      counters.missingDifficultyTracks += 1
    }
    return enrichTrackMeta(row, { timeZone, counters })
  })
  const stats = computeBadgeStats(rows, { timeZone })
  const earnedAt = typeof now === 'function' ? now() : now
  const triggerTrackId = safeTrackId(trackId)

  const existing = db
    .select({ badgeCode: badgesTable.badgeCode, tierCode: badgesTable.tierCode })
    .from(badgesTable)
    .where(eq(badgesTable.userId, userId))
    .all()
  const existingKeys = new Set(existing.map((row) => `${row.badgeCode}:${row.tierCode}`))

  const insertRows = []
  const awarded = []

  for (const definition of BADGE_DEFINITIONS) {
    const value = Number(stats[definition.stat]) || 0
    const reachedIndex = highestBadgeTierIndex(value, definition.thresholds)

    for (let index = 0; index <= reachedIndex; index++) {
      const tier = BADGE_TIERS[index]
      const key = `${definition.code}:${tier.key}`
      if (existingKeys.has(key)) continue

      const row = {
        id: randomUUID(),
        userId,
        badgeCode: definition.code,
        tierCode: tier.key,
        trackId: triggerTrackId,
        earnedAt
      }
      insertRows.push(row)
      awarded.push({
        ...row,
        title: badgeTitle(definition.code, tier.key),
        badgeTitle: definition.title,
        tierLabel: tier.label,
        points: tier.points,
        asset: badgeAsset(definition.code, tier.key)
      })
      existingKeys.add(key)
    }
  }

  const progressRows = BADGE_DEFINITIONS.map((definition) => ({
    id: randomUUID(),
    userId,
    badgeCode: definition.code,
    value: roundProgressValue(stats[definition.stat]),
    updatedAt: earnedAt
  }))

  db.transaction((tx) => {
    if (insertRows.length) {
      tx.insert(badgesTable).values(insertRows).onConflictDoNothing().run()
    }
    for (const row of progressRows) {
      tx.insert(progressTable)
        .values(row)
        .onConflictDoUpdate({
          target: [progressTable.userId, progressTable.badgeCode],
          set: { value: row.value, updatedAt: row.updatedAt }
        })
        .run()
    }
  })

  return {
    userId,
    stats,
    newBadges: awarded,
    tracks: rows.length,
    ...counters
  }
}

// Пересчёт значков без права уронить основное действие: трек, точки или
// заявка уже сохранены, ошибка значков пишется в лог
export function safeRecalculateUserBadges(userId, options = {}) {
  try {
    return recalculateUserBadges(userId, options)
  } catch (error) {
    console.error(
      '[badges] Не удалось пересчитать значки:',
      error instanceof Error ? error.message : String(error)
    )
    return null
  }
}

// Все, на кого влияет изменение трека: владелец и подтверждённые участники
export function badgeAudienceUserIds(trackId, ownerId = null) {
  const ids = new Set()
  if (ownerId) ids.add(String(ownerId))

  const rows = db
    .select({ userId: trackParticipantsTable.userId })
    .from(trackParticipantsTable)
    .where(
      and(
        eq(trackParticipantsTable.trackId, String(trackId ?? '')),
        eq(trackParticipantsTable.status, PARTICIPANT_APPROVED)
      )
    )
    .all()

  for (const row of rows) ids.add(row.userId)
  return [...ids]
}

export function refreshBadgesForUsers(userIds, options = {}) {
  for (const userId of new Set(userIds.filter(Boolean))) {
    safeRecalculateUserBadges(userId, options)
  }
}

// Изменился трек (точки, обратный путь, сложность): пересчитываем всех, кто
// участвовал в походе, а новую ступень привязываем к этому треку
export function refreshBadgesForTrack(trackId, ownerId, options = {}) {
  const { trackIdForAward = trackId, ...rest } = options
  const ids = badgeAudienceUserIds(trackId, ownerId)

  for (const userId of ids) {
    safeRecalculateUserBadges(userId, { ...rest, trackId: trackIdForAward })
  }
}


function progressRowsFor(userId) {
  return db
    .select({
      badgeCode: progressTable.badgeCode,
      value: progressTable.value,
      updatedAt: progressTable.updatedAt
    })
    .from(progressTable)
    .where(eq(progressTable.userId, userId))
    .all()
}

function ensureProgressRows(userId, options = {}) {
  let rows = progressRowsFor(userId)
  if (rows.length < BADGE_DEFINITIONS.length) {
    recalculateUserBadges(userId, options)
    rows = progressRowsFor(userId)
  }
  return rows
}

function unseenRowsFor(earnedRows, seenAt, includeTrackIds) {
  const badgeOrder = new Map(BADGE_DEFINITIONS.map((item, index) => [item.code, index]))
  const tierOrder = new Map(BADGE_TIER_KEYS.map((key, index) => [key, index]))

  return earnedRows
    .filter((row) => !seenAt || String(row.earnedAt) > String(seenAt))
    .slice()
    .sort((a, b) => {
      const byTime = String(a.earnedAt).localeCompare(String(b.earnedAt))
      if (byTime) return byTime
      const byBadge = (badgeOrder.get(a.badgeCode) ?? 99) - (badgeOrder.get(b.badgeCode) ?? 99)
      if (byBadge) return byBadge
      return (tierOrder.get(a.tierCode) ?? 99) - (tierOrder.get(b.tierCode) ?? 99)
    })
    .map((row) => {
      const definition = BADGE_DEFINITIONS.find((item) => item.code === row.badgeCode)
      const tier = BADGE_TIERS.find((item) => item.key === row.tierCode)
      if (!definition || !tier) return null
      return {
        badgeCode: row.badgeCode,
        tierCode: row.tierCode,
        title: badgeTitle(row.badgeCode, row.tierCode),
        badgeTitle: definition.title,
        tierLabel: tier.label,
        points: tier.points,
        asset: badgeAsset(row.badgeCode, row.tierCode),
        earnedAt: row.earnedAt,
        trackId: includeTrackIds ? (row.trackId ?? null) : null
      }
    })
    .filter(Boolean)
}

// Полный ответ для профиля, /badges и тостов. Скрытые треки владельца в чужой
// ответ не раскрываются: trackId отдаём только владельцу
export function buildBadgePayload(userId, options = {}) {
  const {
    includeTrackIds = false,
    includeUnseen = false,
    timeZone = BADGE_TIME_ZONE,
    now = () => new Date().toISOString()
  } = options

  const progressRows = ensureProgressRows(userId, { timeZone, now })
  const progressByCode = new Map(progressRows.map((row) => [row.badgeCode, row]))
  const earnedRows = db
    .select()
    .from(badgesTable)
    .where(eq(badgesTable.userId, userId))
    .all()
  const earnedByKey = new Map(
    earnedRows.map((row) => [`${row.badgeCode}:${row.tierCode}`, row])
  )

  const badges = BADGE_DEFINITIONS.map((definition) => {
    const value = Number(progressByCode.get(definition.code)?.value) || 0
    const tierRows = definition.thresholds.map((threshold, index) => {
      const tier = BADGE_TIERS[index]
      const earned = earnedByKey.get(`${definition.code}:${tier.key}`) ?? null
      return {
        key: tier.key,
        label: tier.label,
        title: badgeTitle(definition.code, tier.key),
        points: tier.points,
        threshold,
        thresholdText: formatBadgeValue(threshold, definition.unit),
        asset: badgeAsset(definition.code, tier.key),
        earned: Boolean(earned),
        earnedAt: earned?.earnedAt ?? null,
        trackId: includeTrackIds ? (earned?.trackId ?? null) : null
      }
    })
    const earnedTiers = tierRows.filter((tier) => tier.earned)
    const currentTier = earnedTiers[earnedTiers.length - 1] ?? null

    return {
      code: definition.code,
      title: definition.title,
      description: definition.description,
      stat: definition.stat,
      unit: definition.unit,
      earned: Boolean(currentTier),
      currentTier,
      tiers: tierRows,
      points: earnedTiers.reduce((sum, tier) => sum + tier.points, 0),
      progress: badgeProgress(definition, value)
    }
  })

  const points = badges.reduce((sum, badge) => sum + badge.points, 0)
  const rank = badgeRankProgress(points)
  const earnedBadges = badges.filter((badge) => badge.earned).length
  const earnedTiers = badges.reduce(
    (sum, badge) => sum + badge.tiers.filter((tier) => tier.earned).length,
    0
  )

  let unseen = []
  if (includeUnseen) {
    const seen = db
      .select({ seenAt: seenTable.seenAt })
      .from(seenTable)
      .where(eq(seenTable.userId, userId))
      .get()
    unseen = unseenRowsFor(earnedRows, seen?.seenAt ?? null, includeTrackIds)
  }

  return {
    ok: true,
    userId,
    badges,
    summary: {
      points,
      rank: rank.current,
      nextRank: rank.next,
      rankPercent: rank.percent,
      pointsToNextRank: rank.pointsToNext,
      maxRank: rank.maxed,
      earnedBadges,
      totalBadges: BADGE_DEFINITIONS.length,
      earnedTiers,
      totalTiers: BADGE_DEFINITIONS.length * BADGE_TIERS.length,
      maxPoints: badgeMaxPoints(),
      unseenCount: unseen.length
    },
    unseen
  }
}


export function markBadgesSeen(userId, seenAt = new Date().toISOString()) {
  const value = typeof seenAt === 'function' ? seenAt() : seenAt
  db.insert(seenTable)
    .values({ userId, seenAt: value })
    .onConflictDoUpdate({ target: seenTable.userId, set: { seenAt: value } })
    .run()

  return { ok: true, seenAt: value }
}

// Бэкфилл: пересчитываем значки всех пользователей и возвращаем сводку
export function recalculateAllUserBadges(options = {}) {
  const {
    timeZone = BADGE_TIME_ZONE,
    onProgress = null,
    now = () => new Date().toISOString()
  } = options
  const stamp = typeof now === 'function' ? now() : now
  const userRows = db.select({ id: usersTable.id }).from(usersTable).all()
  const report = {
    total: userRows.length,
    processed: 0,
    newBadges: 0,
    newByBadge: {},
    scannedGpx: 0,
    missingGpx: 0,
    missingDifficultyTracks: 0,
    errors: []
  }

  for (let index = 0; index < userRows.length; index++) {
    const user = userRows[index]

    try {
      const result = recalculateUserBadges(user.id, {
        now: () => stamp,
        timeZone
      })
      report.processed += 1
      report.newBadges += result.newBadges.length
      report.scannedGpx += result.scannedGpx
      report.missingGpx += result.missingGpx
      report.missingDifficultyTracks += result.missingDifficultyTracks
      for (const badge of result.newBadges) {
        report.newByBadge[badge.badgeCode] = (report.newByBadge[badge.badgeCode] || 0) + 1
      }
      onProgress?.({
        done: index + 1,
        total: userRows.length,
        userId: user.id,
        newBadges: result.newBadges.length,
        tracks: result.tracks
      })
    } catch (error) {
      report.errors.push({
        userId: user.id,
        reason: error instanceof Error ? error.message : String(error)
      })
    }
  }

  return report
}

