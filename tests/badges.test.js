import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import {
  BADGE_DEFINITIONS,
  BADGE_RANKS,
  BADGE_TIERS,
  badgeAsset,
  badgeCalendarKeys,
  badgeProgress,
  badgeRankColor,
  badgeRankProgress,
  badgeTitle,
  computeBadgeStats,
  formatBadgeValue,
  highestBadgeTierIndex
} from '../shared/utils/badges.js'

// ВАЖНО: путь к временной базе ставим до первого импорта серверных модулей,
// иначе db.ts откроет рабочую data/app.db и тесты испортят настоящие данные
const tmpRoot = mkdtempSync(join(tmpdir(), 'mt-badges-'))
process.env.DATABASE_PATH = join(tmpRoot, 'badges.db')

const { runMigrations } = await import('../server/db/migrate.ts')
runMigrations()

const { db, tracks: tracksTable, userBadges, users } = await import('../server/utils/db.ts')
const {
  badgeMetaColumnsFromGpx,
  buildBadgePayload,
  markBadgesSeen,
  recalculateUserBadges
} = await import('../server/utils/badgeEngine.js')
const { publicRankKey, rankKeyForUser, rankKeysForUsers } = await import(
  '../server/utils/userRanks.js'
)

after(() => {
  rmSync(tmpRoot, { recursive: true, force: true })
})

function gpxFromPoints(points) {
  const body = points
    .map((point) => {
      const ele = point.ele === undefined ? '' : `<ele>${point.ele}</ele>`
      const time = point.time ? `<time>${point.time}</time>` : ''
      return `<trkpt lat="${point.lat ?? 43}" lon="${point.lon ?? 42}">${ele}${time}</trkpt>`
    })
    .join('')

  return `<?xml version="1.0"?><gpx version="1.1"><trk><trkseg>${body}</trkseg></trk></gpx>`
}

let userSeq = 0

function addUser(extra = {}) {
  userSeq += 1
  const id = `user-${userSeq}`
  db.insert(users)
    .values({
      id,
      login: id,
      passwordHash: 'test',
      username: id,
      createdAt: new Date().toISOString(),
      ...extra
    })
    .run()

  return id
}

let trackSeq = 0

function addTrack(userId, { gpx, ...overrides } = {}) {
  trackSeq += 1
  const id = overrides.id ?? `track-${trackSeq}`
  const file = join(tmpRoot, `${id}.gpx`)
  writeFileSync(file, gpx ?? gpxFromPoints([{ ele: 1000 }, { ele: 1000 }]))
  const now = new Date().toISOString()

  db.insert(tracksTable)
    .values({
      id,
      userId,
      name: `Трек ${id}`,
      gpxPath: file,
      createdAt: now,
      updatedAt: now,
      ...overrides
    })
    .run()

  return id
}

test('значки: каждая ступень открывается ровно на своём пороге', () => {
  for (const definition of BADGE_DEFINITIONS) {
    definition.thresholds.forEach((threshold, index) => {
      const below = threshold > 1 ? threshold - 1 : threshold - 0.01
      const before = highestBadgeTierIndex(below, definition.thresholds)
      const at = highestBadgeTierIndex(threshold, definition.thresholds)

      assert.ok(before < index, `${definition.code}: до порога ${threshold} ступень ${index}`)
      assert.equal(at, index, `${definition.code}: на пороге ${threshold} ступень ${index}`)
    })

    const top = definition.thresholds.at(-1)
    assert.equal(
      highestBadgeTierIndex(top + 100000, definition.thresholds),
      definition.thresholds.length - 1
    )
    const progress = badgeProgress(definition, top)
    assert.equal(progress.maxed, true)
    assert.equal(progress.percent, 100)
    assert.equal(progress.nextThresholdText, null)
    assert.equal(badgeTitle(definition.code, BADGE_TIERS[0].key), `${definition.title}, уровень Бронза`)
  }
})

test('значки: все 70 картинок ступеней лежат в public/badges', () => {
  let count = 0

  for (const definition of BADGE_DEFINITIONS) {
    for (const tier of BADGE_TIERS) {
      const asset = badgeAsset(definition.code, tier.key)
      const file = join(process.cwd(), 'public', asset.replace(/^\//, ''))
      assert.equal(existsSync(file), true, `нет файла ${asset}`)
      count += 1
    }
  }

  assert.equal(count, 70)
  assert.equal(readdirSync(join(process.cwd(), 'public', 'badges')).length, 70)
})

test('значки: статистика считает выходные и серии по московскому календарю', () => {
  // 2024-01-05 22:30 UTC — это уже суббота 6 января, 01:30 по Москве
  const saturdayMorningMsk = { startedAt: '2024-01-05T22:30:00.000Z' }
  const msk = computeBadgeStats([saturdayMorningMsk])
  const utc = computeBadgeStats([saturdayMorningMsk], { timeZone: 'UTC' })

  assert.equal(msk.weekendCount, 1)
  assert.equal(utc.weekendCount, 0)
  assert.equal(badgeCalendarKeys('2024-01-05T22:30:00.000Z').weekday, 6)

  const weekends = [
    '2024-01-06T09:00:00.000Z',
    '2024-01-13T09:00:00.000Z',
    '2024-01-20T09:00:00.000Z'
  ].map((startedAt) => ({ startedAt }))
  const streak = computeBadgeStats(weekends)
  assert.equal(streak.weekendCount, 3)
  assert.equal(streak.maxWeekStreak, 3)

  const months = computeBadgeStats([
    { startedAt: '2024-01-31T12:00:00.000Z' },
    { startedAt: '2024-02-01T12:00:00.000Z' },
    { startedAt: '2024-04-01T12:00:00.000Z' }
  ])
  assert.equal(months.maxMonthStreak, 2)

  const elevation = computeBadgeStats([
    { badgeMaxElevationM: null, maxElevationM: 2500 },
    { badgeMaxElevationM: 3100, maxElevationM: 100 }
  ])
  assert.equal(elevation.maxElevationM, 3100)

  const dawnNight = computeBadgeStats([
    { hasDawn: true, hasNight: false },
    { hasDawn: true, hasNight: true }
  ])
  assert.equal(dawnNight.dawnCount, 2)
  assert.equal(dawnNight.nightCount, 1)
})

test('значки: рассвет и ночь определяются по Москве, время без отметки не учитывается', () => {
  // 05:30 по Москве — рассвет, но уже не ночь
  const dawn = badgeMetaColumnsFromGpx(
    gpxFromPoints([
      { ele: 1200, time: '2024-01-06T02:30:00.000Z' },
      { ele: 1500, time: '2024-01-06T02:31:00.000Z' }
    ])
  )
  assert.equal(dawn.hasDawn, true)
  assert.equal(dawn.hasNight, false)
  assert.equal(dawn.badgeMaxElevationM, 1500)

  // 23:00 по Москве — ночь, не рассвет
  const night = badgeMetaColumnsFromGpx(
    gpxFromPoints([
      { ele: 900, time: '2024-01-06T20:00:00.000Z' },
      { ele: 950, time: '2024-01-06T20:01:00.000Z' }
    ])
  )
  assert.equal(night.hasDawn, false)
  assert.equal(night.hasNight, true)

  // Трек без времени: даже с высотой не даёт рассвет и ночь
  const timeless = badgeMetaColumnsFromGpx(gpxFromPoints([{ ele: 1900 }, { ele: 2100 }]))
  assert.equal(timeless.hasDawn, false)
  assert.equal(timeless.hasNight, false)
  assert.equal(timeless.badgeMaxElevationM, 2100)

  assert.equal(formatBadgeValue(1200, 'm'), '1 200 м')
  assert.equal(formatBadgeValue(2, 'weeks'), '2 недели')
})


test('значки: начисление идемпотентно, trackId скрыт от чужих, после удаления трека — null', () => {
  const userId = addUser()
  const otherId = addUser()
  const gpx = gpxFromPoints([
    { ele: 800, time: '2024-01-06T02:30:00.000Z' },
    { ele: 1500, time: '2024-01-06T02:31:00.000Z' }
  ])
  const trackId = addTrack(userId, {
    gpx,
    distanceKm: 30,
    ascentM: 1200,
    descentM: 500,
    movingTimeMin: 300,
    difficultyStatus: 'ok',
    difficultyLevel: 'hard',
    startedAt: '2024-01-06T07:00:00.000Z'
  })

  const first = recalculateUserBadges(userId, {
    now: '2024-01-07T00:00:00.000Z',
    trackId
  })
  assert.equal(first.newBadges.length, 11)
  assert.equal(first.stats.dawnCount, 1)
  assert.equal(first.stats.nightCount, 0)

  const second = recalculateUserBadges(userId, {
    now: '2024-01-07T01:00:00.000Z',
    trackId
  })
  assert.equal(second.newBadges.length, 0)

  const earnedRows = db
    .select()
    .from(userBadges)
    .where(eq(userBadges.userId, userId))
    .all()
  assert.equal(earnedRows.length, 11)
  assert.equal(earnedRows.every((row) => row.trackId === trackId), true)
  assert.equal(earnedRows.every((row) => row.earnedAt === '2024-01-07T00:00:00.000Z'), true)

  const own = buildBadgePayload(userId, { includeTrackIds: true, includeUnseen: true })
  assert.equal(own.badges.length, BADGE_DEFINITIONS.length)
  assert.equal(own.summary.points, 13)
  assert.equal(own.summary.earnedBadges, 9)
  assert.equal(own.summary.earnedTiers, 11)
  assert.equal(own.summary.rank.title, 'Новичок')
  assert.equal(own.summary.nextRank.title, 'Турист')
  assert.equal(own.summary.pointsToNextRank, 7)
  assert.equal(own.summary.rankPercent, 65)
  assert.equal(own.summary.maxPoints, 532)
  assert.equal(own.unseen.length, 11)
  assert.equal(own.unseen.every((item) => item.trackId === trackId), true)
  assert.equal(own.unseen.every((item) => existsSync(join(process.cwd(), 'public', item.asset))), true)


  const publicView = buildBadgePayload(userId, { includeTrackIds: false, includeUnseen: false })
  assert.equal(publicView.unseen.length, 0)
  assert.equal(
    publicView.badges.every((badge) => badge.tiers.every((tier) => tier.trackId === null)),
    true
  )
  assert.equal(publicView.summary.unseenCount, 0)

  // Чужой (не владелец) trackId тоже не получает, даже если попросит unseen
  const otherView = buildBadgePayload(userId, { includeTrackIds: false, includeUnseen: true })
  assert.equal(otherView.unseen.every((item) => item.trackId === null), true)

  markBadgesSeen(userId, '2999-01-01T00:00:00.000Z')
  const seen = buildBadgePayload(userId, { includeTrackIds: true, includeUnseen: true })
  assert.equal(seen.unseen.length, 0)
  assert.equal(seen.summary.unseenCount, 0)

  // Удалили трек: ступени остаются, ссылка на трек обнуляется
  db.delete(tracksTable).where(eq(tracksTable.id, trackId)).run()
  const afterDelete = db
    .select()
    .from(userBadges)
    .where(eq(userBadges.userId, userId))
    .all()
  assert.equal(afterDelete.length, 11)
  assert.equal(afterDelete.every((row) => row.trackId === null), true)

  // другой пользователь не видит чужих начислений
  const otherPayload = buildBadgePayload(otherId)
  assert.equal(otherPayload.summary.points, 0)
  assert.equal(otherPayload.summary.rank.title, 'Новичок')
})

test('значки: трек без времени не даёт рассвет/ночь и высоту берёт из GPX', () => {
  const userId = addUser()
  const gpx = gpxFromPoints([{ ele: 1900 }, { ele: 2100 }])
  const trackId = addTrack(userId, {
    gpx,
    distanceKm: 12,
    ascentM: 300,
    descentM: 100,
    movingTimeMin: 60,
    difficultyStatus: 'ok',
    difficultyLevel: 'easy',
    startedAt: '2024-01-08T07:00:00.000Z'
  })

  const result = recalculateUserBadges(userId, { trackId })
  assert.equal(result.stats.dawnCount, 0)
  assert.equal(result.stats.nightCount, 0)
  assert.equal(result.stats.maxElevationM, 2100)
  assert.equal(
    result.newBadges.some((badge) => badge.badgeCode === 'rassvet' || badge.badgeCode === 'noch'),
    false
  )
  assert.equal(result.newBadges.filter((badge) => badge.badgeCode === 'vysokaya-tochka').length, 2)

  const row = db.select().from(tracksTable).where(eq(tracksTable.id, trackId)).get()
  assert.equal(row.badgeMetaVersion, 1)
  assert.equal(row.hasDawn, false)
  assert.equal(row.hasNight, false)
  assert.equal(row.badgeMaxElevationM, 2100)
})

test('значки: ранги меняются на порогах очков и упираются в максимальный', () => {
  assert.equal(badgeRankProgress(0).current.title, 'Новичок')
  assert.equal(badgeRankProgress(19).current.title, 'Новичок')
  assert.equal(badgeRankProgress(19).next.title, 'Турист')
  assert.equal(badgeRankProgress(19).pointsToNext, 1)
  assert.equal(badgeRankProgress(20).current.title, 'Турист')
  assert.equal(badgeRankProgress(60).current.title, 'Походник')
  assert.equal(badgeRankProgress(280).current.title, 'Покоритель вершин')

  const top = badgeRankProgress(532)
  assert.equal(top.maxed, true)
  assert.equal(top.current.title, 'Легенда гор')
  assert.equal(top.percent, 100)
  assert.equal(top.pointsToNext, 0)
})

test('значки: у всех рангов есть описание, порог очков и цвет рамки аватара', () => {
  assert.deepEqual(
    BADGE_RANKS.map((rank) => rank.minPoints),
    [0, 20, 60, 140, 280, 420]
  )
  assert.equal(BADGE_RANKS[0].color, null)
  assert.equal(BADGE_RANKS[0].ringTitle, 'Без рамки')

  const ringRanks = BADGE_RANKS.filter((rank) => rank.color)
  assert.equal(ringRanks.length, 5)
  assert.equal(ringRanks.at(-1).title, 'Легенда гор')
  assert.equal(ringRanks.at(-1).ringTitle, 'Алмазная рамка')
  assert.deepEqual(
    ringRanks.map((rank) => rank.ringTitle),
    [
      'Бронзовая рамка',
      'Серебряная рамка',
      'Золотая рамка',
      'Платиновая рамка',
      'Алмазная рамка'
    ]
  )
  assert.equal(new Set(ringRanks.map((rank) => rank.color)).size, ringRanks.length)
  assert.equal(
    BADGE_RANKS.every((rank) => rank.description.trim().length > 0),
    true
  )
  assert.equal(badgeRankProgress(20).current.color, ringRanks[0].color)
  assert.equal(badgeRankProgress(420).current.ringTitle, 'Алмазная рамка')
  assert.equal(badgeRankColor('turist'), '#b87333')
  assert.equal(badgeRankColor('novichok'), '')
  assert.equal(badgeRankColor('unknown'), '')
})

test('значки: ключ ранга для карточек считается по сумме ступеней пачкой', () => {
  const turistId = addUser()
  const noviceId = addUser()
  const emptyId = addUser()
  const earnedAt = new Date().toISOString()
  const codes = BADGE_DEFINITIONS.slice(0, 4).map((badge) => badge.code)

  db.insert(userBadges)
    .values(
      codes.map((badgeCode, index) => ({
        id: `rank-test-${turistId}-${index}`,
        userId: turistId,
        badgeCode,
        tierCode: 'gold',
        earnedAt
      }))
    )
    .run()
  db.insert(userBadges)
    .values({
      id: `rank-test-${noviceId}`,
      userId: noviceId,
      badgeCode: codes[0],
      tierCode: 'bronze',
      earnedAt
    })
    .run()

  const keys = rankKeysForUsers([turistId, noviceId, emptyId, turistId, ''])
  assert.equal(keys.get(turistId), 'turist')
  assert.equal(keys.get(noviceId), 'novichok')
  assert.equal(keys.get(emptyId), 'novichok')
  assert.equal(keys.size, 3)
  assert.equal(rankKeysForUsers([]).size, 0)
  assert.equal(rankKeyForUser(turistId), 'turist')
  assert.equal(rankKeyForUser('unknown-user'), 'novichok')
  assert.equal(rankKeyForUser(null), 'novichok')

  // Приватность карточек: скрытая статистика и скрытый профиль без рамки
  assert.equal(publicRankKey({ showStats: true, profileVisibility: 'public' }, 'turist'), 'turist')
  assert.equal(publicRankKey({ showStats: false, profileVisibility: 'public' }, 'turist'), '')
  assert.equal(publicRankKey({ showStats: true, profileVisibility: 'hidden' }, 'turist'), '')
  assert.equal(publicRankKey({ showStats: true, profileVisibility: 'members' }, 'turist'), 'turist')
  assert.equal(publicRankKey(null, 'turist'), '')
})

