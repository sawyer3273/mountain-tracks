// Достижения («ачивки») пользователя: каталог, пороги, очки, ранги и чистый расчёт
// статистики по трекам. Модуль общий для сервера и клиента: сервер начисляет
// достижения по этим правилам, а интерфейс показывает пороги и прогресс без
// дублирования чисел.

export const BADGE_TIME_ZONE = 'Europe/Moscow'

export const BADGE_TIERS = [
  { key: 'bronze', label: 'Бронза', assetSuffix: 'bronza', points: 1 },
  { key: 'silver', label: 'Серебро', assetSuffix: 'serebro', points: 2 },
  { key: 'gold', label: 'Золото', assetSuffix: 'zoloto', points: 5 },
  { key: 'platinum', label: 'Платина', assetSuffix: 'platina', points: 10 },
  { key: 'diamond', label: 'Алмаз', assetSuffix: 'almaz', points: 20 }
]

export const BADGE_TIER_KEYS = BADGE_TIERS.map((tier) => tier.key)

const TIER_BY_KEY = new Map(BADGE_TIERS.map((tier) => [tier.key, tier]))

export function badgeTierInfo(tierKey) {
  return TIER_BY_KEY.get(tierKey) ?? null
}

export function badgeTierPoints(tierKey) {
  return TIER_BY_KEY.get(tierKey)?.points ?? 0
}

export function badgeAsset(code, tierKey) {
  const tier = badgeTierInfo(tierKey)
  if (!tier) return null

  return `/badges/${code}_${tier.assetSuffix}.svg`
}

// Порядок значков задаёт порядок карточек в интерфейсе. thresholds — пороги
// ступеней в том же порядке, что и BADGE_TIERS.
export const BADGE_DEFINITIONS = [
  {
    code: 'kilometry',
    title: 'Километры',
    description: 'Суммарная длина всех походов.',
    stat: 'distanceKm',
    unit: 'km',
    thresholds: [25, 100, 300, 800, 2000]
  },
  {
    code: 'podyom',
    title: 'Подъём',
    description: 'Суммарный набор высоты на всех походах.',
    stat: 'ascentM',
    unit: 'm',
    thresholds: [1000, 5000, 15000, 40000, 100000]
  },
  {
    code: 'spusk',
    title: 'Спуск',
    description: 'Суммарный сброс высоты на всех походах.',
    stat: 'descentM',
    unit: 'm',
    thresholds: [1000, 5000, 15000, 40000, 100000]
  },
  {
    code: 'pohodnik',
    title: 'Походник',
    description: 'Походы, в которых вы участвовали.',
    stat: 'hikeCount',
    unit: 'hikes',
    thresholds: [1, 10, 30, 75, 150]
  },
  {
    code: 'vyhodnye',
    title: 'Выходные в горах',
    description: 'Походы, начавшиеся в субботу или воскресенье.',
    stat: 'weekendCount',
    unit: 'hikes',
    thresholds: [1, 5, 15, 40, 80]
  },
  {
    code: 'nedeli',
    title: 'Недели подряд',
    description: 'Самая длинная серия недель, в каждой из которых был поход.',
    stat: 'maxWeekStreak',
    unit: 'weeks',
    thresholds: [2, 4, 8, 16, 32]
  },
  {
    code: 'mesyatsy',
    title: 'Месяцы подряд',
    description: 'Самая длинная серия месяцев с походами.',
    stat: 'maxMonthStreak',
    unit: 'months',
    thresholds: [2, 3, 6, 12, 24]
  },
  {
    code: 'dolgiy-den',
    title: 'Долгий день',
    description: 'Самый длинный поход за один день.',
    stat: 'maxSingleDistanceKm',
    unit: 'km',
    thresholds: [10, 20, 35, 50, 80]
  },
  {
    code: 'krutoy-den',
    title: 'Крутой день',
    description: 'Самый большой набор высоты за один поход.',
    stat: 'maxSingleAscentM',
    unit: 'm',
    thresholds: [500, 1000, 1500, 2500, 4000]
  },
  {
    code: 'ves-den',
    title: 'Целый день в горах',
    description: 'Суммарное время в движении на всех походах.',
    stat: 'movingTimeHours',
    unit: 'h',
    thresholds: [10, 50, 150, 400, 1000]
  },
  {
    code: 'vysokaya-tochka',
    title: 'Высокая точка',
    description: 'Самая высокая точка, достигнутая на треках.',
    stat: 'maxElevationM',
    unit: 'm',
    thresholds: [1000, 2000, 3000, 4000, 5000]
  },
  {
    code: 'slozhnye',
    title: 'Сложные маршруты',
    description: 'Походы сложности «Сложный» и «Очень сложный».',
    stat: 'difficultCount',
    unit: 'hikes',
    thresholds: [1, 5, 15, 40, 80]
  },
  {
    code: 'rassvet',
    title: 'Рассвет',
    description: 'Походы, заставшие рассвет с 03:00 до 06:00.',
    stat: 'dawnCount',
    unit: 'hikes',
    thresholds: [1, 5, 15, 35, 75]
  },
  {
    code: 'noch',
    title: 'Ночной поход',
    description: 'Походы, заставшие ночь с 22:00 до 05:00.',
    stat: 'nightCount',
    unit: 'hikes',
    thresholds: [1, 5, 15, 35, 75]
  }
]

export const BADGE_CODES = BADGE_DEFINITIONS.map((badge) => badge.code)

const BADGE_BY_CODE = new Map(BADGE_DEFINITIONS.map((badge) => [badge.code, badge]))

export function badgeDefinition(code) {
  return BADGE_BY_CODE.get(code) ?? null
}

export function badgeTitle(code, tierKey) {
  const definition = badgeDefinition(code)
  const tier = badgeTierInfo(tierKey)
  if (!definition || !tier) return ''

  return `${definition.title}, уровень ${tier.label}`
}

export const BADGE_STAT_KEYS = [
  'distanceKm',
  'ascentM',
  'descentM',
  'hikeCount',
  'weekendCount',
  'maxWeekStreak',
  'maxMonthStreak',
  'maxSingleDistanceKm',
  'maxSingleAscentM',
  'movingTimeHours',
  'maxElevationM',
  'difficultCount',
  'dawnCount',
  'nightCount'
]

// Ранги считаются по сумме очков за все полученные ступени значков.
// color — цвет рамки аватара (у стартового ранга рамки нет), ringTitle —
// подпись рамки для страницы со списком всех рангов.
export const BADGE_RANKS = [
  {
    key: 'novichok',
    title: 'Новичок',
    minPoints: 0,
    color: null,
    ringTitle: 'Без рамки',
    description: 'Старт: достижений пока нет, аватар без цветной рамки.'
  },
  {
    key: 'turist',
    title: 'Турист',
    minPoints: 20,
    color: '#b87333',
    ringTitle: 'Бронзовая рамка',
    description: 'Первые ступени: походы, километры, подъёмы и выходные в горах.'
  },
  {
    key: 'pohodnik',
    title: 'Походник',
    minPoints: 60,
    color: '#9aa7b5',
    ringTitle: 'Серебряная рамка',
    description: 'Регулярные походы, первые серии недель и более длинные маршруты.'
  },
  {
    key: 'opytnyy',
    title: 'Опытный походник',
    minPoints: 140,
    color: '#ffc52a',
    ringTitle: 'Золотая рамка',
    description: 'Много походов и километров, серьёзный набор высоты и сложные маршруты.'
  },
  {
    key: 'pokoritel',
    title: 'Покоритель вершин',
    minPoints: 280,
    color: '#6c8aa6',
    ringTitle: 'Платиновая рамка',
    description: 'Высокие вершины, длинные серии и почти все основные ступени достижений.'
  },
  {
    key: 'legenda',
    title: 'Легенда гор',
    minPoints: 420,
    color: '#52c7ee',
    ringTitle: 'Алмазная рамка',
    description: 'Максимальный ранг: собрана большая часть ступеней всех 14 достижений.'
  }
]

const RANK_BY_KEY = new Map(BADGE_RANKS.map((rank) => [rank.key, rank]))

export function badgeRankInfo(key) {
  return RANK_BY_KEY.get(key) ?? null
}

// Цвет рамки по ключу ранга: интерфейс не зависит от того, пришло ли поле
// color в ответе API (например, при старом кэше сервера)
export function badgeRankColor(key) {
  return RANK_BY_KEY.get(key)?.color || ''
}

export function badgeMaxPoints() {
  const perBadge = BADGE_TIERS.reduce((sum, tier) => sum + tier.points, 0)

  return perBadge * BADGE_DEFINITIONS.length
}

export function badgeRankForPoints(points) {
  const value = Math.max(0, Number(points) || 0)
  let index = 0

  for (let i = 0; i < BADGE_RANKS.length; i++) {
    if (value >= BADGE_RANKS[i].minPoints) index = i
  }

  return { ...BADGE_RANKS[index], index, points: value }
}

export function badgeRankProgress(points) {
  const current = badgeRankForPoints(points)
  const next = BADGE_RANKS[current.index + 1] ?? null
  const base = current.minPoints
  const target = next?.minPoints ?? null
  const percent =
    target === null
      ? 100
      : Math.max(0, Math.min(100, Math.round(((current.points - base) / (target - base)) * 100)))

  return {
    current,
    next: next ? { ...next, index: current.index + 1 } : null,
    pointsToNext: target === null ? 0 : Math.max(0, target - current.points),
    percent,
    maxed: next === null
  }
}

function finiteNonNegative(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : 0
}

function localDateFormatter(timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23'
  })
}

const dateFormatterCache = new Map()

function formatterFor(timeZone) {
  const key = timeZone || BADGE_TIME_ZONE
  let formatter = dateFormatterCache.get(key)
  if (!formatter) {
    formatter = localDateFormatter(key)
    dateFormatterCache.set(key, formatter)
  }
  return formatter
}

function partsMap(formatter, date) {
  const map = {}
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') map[part.type] = part.value
  }
  return map
}

// Календарные части момента в часовом поясе пользователя (по умолчанию Москва:
// отдельной колонки часового пояса в профиле пока нет)
export function badgeLocalParts(value, timeZone = BADGE_TIME_ZONE) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null

  const parts = partsMap(formatterFor(timeZone), date)
  const year = Number(parts.year)
  const month = Number(parts.month)
  const day = Number(parts.day)
  const hour = Number(parts.hour)

  if (![year, month, day, hour].every(Number.isFinite)) return null

  return { year, month, day, hour }
}

function dayNumber(year, month, day) {
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000)
}

function weekdayOfDayNumber(dayIndex) {
  // 1970-01-01 — четверг (4)
  return (((dayIndex + 4) % 7) + 7) % 7
}

// Ключи недели (понедельник) и месяца для серий. Считаем по локальному
// календарю, а не по UTC, иначе поход в 01:00 по Москве уехал бы вчера
export function badgeCalendarKeys(startedAt, timeZone = BADGE_TIME_ZONE) {
  if (!startedAt) return null
  const parts = badgeLocalParts(startedAt, timeZone)
  if (!parts) return null

  const day = dayNumber(parts.year, parts.month, parts.day)
  const weekday = weekdayOfDayNumber(day)
  const mondayOffset = (weekday + 6) % 7

  return {
    weekday,
    day,
    week: day - mondayOffset,
    month: parts.year * 12 + (parts.month - 1)
  }
}

function longestConsecutive(sortedValues, step) {
  if (!sortedValues.length) return 0

  let best = 1
  let current = 1

  for (let i = 1; i < sortedValues.length; i++) {
    if (sortedValues[i] - sortedValues[i - 1] === step) {
      current += 1
    } else if (sortedValues[i] !== sortedValues[i - 1]) {
      current = 1
    }
    if (current > best) best = current
  }

  return best
}

function peakElevationOf(track) {
  const raw = track?.badgeMaxElevationM
  if (raw !== null && raw !== undefined && raw !== '') {
    const badgeValue = Number(raw)
    if (Number.isFinite(badgeValue)) return badgeValue
  }

  const rawDifficulty = track?.maxElevationM
  if (rawDifficulty === null || rawDifficulty === undefined || rawDifficulty === '') return null
  const difficultyValue = Number(rawDifficulty)
  return Number.isFinite(difficultyValue) ? difficultyValue : null
}

function isDifficultTrack(track) {
  return track?.difficultyLevel === 'hard' || track?.difficultyLevel === 'extreme'
}


// Чистая статистика для значков по списку треков (свои + подтверждённые чужие).
// Треки без времени точек не дают рассвет/ночь: флаги для них остаются false.
export function computeBadgeStats(tracks = [], { timeZone = BADGE_TIME_ZONE } = {}) {
  const stats = Object.fromEntries(BADGE_STAT_KEYS.map((key) => [key, 0]))
  const weekDays = new Set()
  const monthNumbers = new Set()
  let movingMinutes = 0

  for (const track of Array.isArray(tracks) ? tracks : []) {
    if (!track) continue

    stats.hikeCount += 1

    const distanceKm = finiteNonNegative(track.distanceKm)
    const ascentM = finiteNonNegative(track.ascentM)
    const descentM = finiteNonNegative(track.descentM)
    const movingTimeMin = finiteNonNegative(track.movingTimeMin)

    stats.distanceKm += distanceKm
    stats.ascentM += ascentM
    stats.descentM += descentM
    movingMinutes += movingTimeMin

    if (distanceKm > stats.maxSingleDistanceKm) stats.maxSingleDistanceKm = distanceKm
    if (ascentM > stats.maxSingleAscentM) stats.maxSingleAscentM = ascentM

    const peak = peakElevationOf(track)
    if (peak !== null && peak > stats.maxElevationM) stats.maxElevationM = peak

    if (isDifficultTrack(track)) stats.difficultCount += 1
    if (track.hasDawn === true) stats.dawnCount += 1
    if (track.hasNight === true) stats.nightCount += 1

    const keys = badgeCalendarKeys(track.startedAt, timeZone)
    if (keys) {
      if (keys.weekday === 0 || keys.weekday === 6) stats.weekendCount += 1
      weekDays.add(keys.week)
      monthNumbers.add(keys.month)
    }
  }

  stats.movingTimeHours = movingMinutes / 60
  stats.maxWeekStreak = longestConsecutive([...weekDays].sort((a, b) => a - b), 7)
  stats.maxMonthStreak = longestConsecutive([...monthNumbers].sort((a, b) => a - b), 1)

  return stats
}

export function highestBadgeTierIndex(value, thresholds) {
  const number = Number(value) || 0
  let index = -1
  for (let i = 0; i < thresholds.length; i++) {
    if (number >= thresholds[i]) index = i
  }
  return index
}

export function badgeProgress(definition, value) {
  const badge = typeof definition === 'string' ? badgeDefinition(definition) : definition
  if (!badge) return null

  const number = Math.max(0, Number(value) || 0)
  const thresholds = badge.thresholds
  const tierIndex = highestBadgeTierIndex(number, thresholds)
  const nextTierIndex = tierIndex + 1 < thresholds.length ? tierIndex + 1 : -1
  const nextThreshold = nextTierIndex >= 0 ? thresholds[nextTierIndex] : null
  const reachedThreshold = tierIndex >= 0 ? thresholds[tierIndex] : 0

  let percent = 0
  if (nextThreshold === null) {
    percent = 100
  } else if (nextThreshold > reachedThreshold) {
    percent = Math.round(((number - reachedThreshold) / (nextThreshold - reachedThreshold)) * 100)
  }
  percent = Math.max(0, Math.min(100, percent))

  return {
    value: number,
    valueText: formatBadgeValue(number, badge.unit),
    tierIndex,
    tierKey: tierIndex >= 0 ? BADGE_TIERS[tierIndex].key : null,
    nextTierIndex,
    nextTierKey: nextTierIndex >= 0 ? BADGE_TIERS[nextTierIndex].key : null,
    nextThreshold,
    nextThresholdText: nextThreshold === null ? null : formatBadgeValue(nextThreshold, badge.unit),
    remaining: nextThreshold === null ? 0 : Math.max(0, nextThreshold - number),
    percent,
    maxed: nextThreshold === null
  }
}

function pluralRu(count, one, few, many) {
  const abs = Math.abs(Math.trunc(count)) % 100
  const last = abs % 10
  if (abs > 10 && abs < 20) return many
  if (last === 1) return one
  if (last >= 2 && last <= 4) return few
  return many
}

function groupThousands(integerText) {
  return integerText.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

function numberText(value, digits = 0) {
  const raw = Math.max(0, Number(value) || 0)
  const factor = 10 ** digits
  const floored = Math.floor(raw * factor + 1e-9) / factor
  const fixed = floored.toFixed(digits)
  const [whole, fraction] = fixed.split('.')

  return fraction ? `${groupThousands(whole)},${fraction}` : groupThousands(whole)
}

// Подпись значения и порога в одном формате: «1 000 м», «10 походов», «3 недели»
export function formatBadgeValue(value, unit) {
  const number = Math.max(0, Number(value) || 0)

  if (unit === 'km') {
    const text = numberText(number, 1)
    return `${text} км`
  }
  if (unit === 'm') return `${numberText(number, 0)} м`
  if (unit === 'h') return `${numberText(number, 1)} ч`

  const count = Math.floor(number)
  const text = groupThousands(String(count))

  if (unit === 'weeks') {
    return `${text} ${pluralRu(count, 'неделя', 'недели', 'недель')}`
  }
  if (unit === 'months') {
    return `${text} ${pluralRu(count, 'месяц', 'месяца', 'месяцев')}`
  }

  return `${text} ${pluralRu(count, 'поход', 'похода', 'походов')}`
}

