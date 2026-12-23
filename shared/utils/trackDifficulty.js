// Публичные правила сложности трека для клиента и сервера: названия уровней,
// разбор фильтров списка и сортировка. Сами коэффициенты и расчёт балла лежат
// в серверном модуле server/utils/trackDifficulty.js — здесь только то, что
// нужно интерфейсу и API без дублирования формулы.

export const DIFFICULTY_LEVELS = [
  { key: 'easy', label: 'Лёгкий', order: 1, maxScore: 10, scoreRange: 'до 10' },
  { key: 'medium', label: 'Средний', order: 2, maxScore: 20, scoreRange: '10–20' },
  { key: 'hard', label: 'Сложный', order: 3, maxScore: 35, scoreRange: '20–35' },
  { key: 'extreme', label: 'Очень сложный', order: 4, maxScore: null, scoreRange: 'выше 35' }
]

export const DIFFICULTY_LEVEL_KEYS = DIFFICULTY_LEVELS.map((level) => level.key)

// Градация уровней по баллу в одном тексте: показывается рядом с оценкой
// на странице трека и в подсказке бейджа
export function difficultyGradationText() {
  return DIFFICULTY_LEVELS.map(
    (level) => `${level.label}: ${level.scoreRange} б.`
  ).join(' · ')
}

export const DIFFICULTY_STATUS = {
  OK: 'ok',
  NO_ELEVATION: 'no_elevation',
  TOO_SHORT: 'too_short',
  NO_RELIEF: 'no_relief',
  ERROR: 'error'
}

// Пороги уклона и окно, по которому он считается. Лежат в общем модуле, чтобы
// подсветка крутых участков на профиле высоты и аналитика использовали те же
// правила, что и серверный расчёт сложности
export const DIFFICULTY_SLOPE = {
  windowM: 100,
  minWindowM: 20,
  steepPct: 20,
  verySteepPct: 35,
  steepDescentPct: 30
}

// Километры-усилия по Нейсмиту: 100 м набора = 1 км горизонтали. Та же цифра
// нужна серверной оценке сложности (DIFFICULTY_CONFIG.effortAscentDivisorM)
// и клиентской аналитике трека
export const EFFORT_ASCENT_DIVISOR_M = 100

const DIFFICULTY_STATUS_VALUES = new Set(Object.values(DIFFICULTY_STATUS))

export function isDifficultyLevel(value) {
  return DIFFICULTY_LEVEL_KEYS.includes(value)
}

export function difficultyLevelInfo(level) {
  return DIFFICULTY_LEVELS.find((item) => item.key === level) ?? null
}

export function difficultyLevelLabel(level) {
  return difficultyLevelInfo(level)?.label ?? ''
}

export function difficultyLevelScoreRange(level) {
  return difficultyLevelInfo(level)?.scoreRange ?? ''
}

export function normalizeDifficultyStatus(value) {
  return DIFFICULTY_STATUS_VALUES.has(value) ? value : null
}

function finiteOrNull(value) {
  if (value === null || value === undefined || value === '') return null

  const number = Number(value)

  return Number.isFinite(number) ? number : null
}

function round1(value) {
  const number = finiteOrNull(value)

  return number === null ? null : Math.round(number * 10) / 10
}

// Поля сложности из строки БД или ответа API в одном виде. Старые треки без
// новых колонок получают null — интерфейс покажет состояние «ещё не рассчитано»
export function normalizeDifficultyTrackFields(source = {}) {
  const distanceKm = Math.max(0, Number(source.distanceKm) || 0)
  const ascentM = Math.max(0, Number(source.ascentM) || 0)
  const maxElevationM = round1(source.maxElevationM)
  const minElevationM = round1(source.minElevationM)
  const range =
    maxElevationM !== null && minElevationM !== null
      ? round1(Math.max(0, maxElevationM - minElevationM))
      : null
  const ascentPerKm =
    round1(source.ascentPerKm) ??
    (distanceKm > 0 ? round1(ascentM / distanceKm) : null)

  return {
    difficultyStatus: normalizeDifficultyStatus(source.difficultyStatus),
    difficultyScore: round1(source.difficultyScore),
    difficultyLevel: isDifficultyLevel(source.difficultyLevel) ? source.difficultyLevel : null,
    maxElevationM,
    minElevationM,
    elevationRangeM: range,
    avgSlopePct: round1(source.avgSlopePct),
    maxSlopePct: round1(source.maxSlopePct),
    steepSharePct: round1(source.steepSharePct),
    steepShare35Pct: round1(source.steepShare35Pct),
    steepDescentSharePct: round1(source.steepDescentSharePct),
    ascentPerKm,
    estimatedTimeH: round1(source.estimatedTimeH),
    difficultyVersion: finiteOrNull(source.difficultyVersion),
    difficultyUpdatedAt:
      typeof source.difficultyUpdatedAt === 'string' && source.difficultyUpdatedAt
        ? source.difficultyUpdatedAt
        : null
  }
}

// difficulty=easy,medium или повторяющиеся параметры запроса
export function parseDifficultyList(value) {
  const raw = Array.isArray(value) ? value : [value]
  const levels = []

  for (const item of raw) {
    for (const part of String(item ?? '').split(',')) {
      const key = part.trim().toLowerCase()
      if (isDifficultyLevel(key) && !levels.includes(key)) levels.push(key)
    }
  }

  return levels
}

function nonNegativeNumber(value) {
  const raw = Array.isArray(value) ? value[0] : value
  if (raw === null || raw === undefined || raw === '') return null

  const number = Number(raw)

  return Number.isFinite(number) && number >= 0 ? number : null
}

// Параметры списка треков: сложность, сортировка и диапазоны. Неизвестные
// значения игнорируются, чтобы старые ссылки и мусор в адресе не ломали выдачу
export function parseTrackListFilters(query = {}) {
  const source = query && typeof query === 'object' ? query : {}
  const sort =
    source.sort === 'difficulty_asc' || source.sort === 'difficulty_desc'
      ? source.sort
      : 'date'

  return {
    difficulty: parseDifficultyList(source.difficulty),
    sort,
    distanceMin: nonNegativeNumber(source.distanceMin),
    distanceMax: nonNegativeNumber(source.distanceMax),
    ascentMin: nonNegativeNumber(source.ascentMin),
    ascentMax: nonNegativeNumber(source.ascentMax)
  }
}

export function hasTrackListFilters(filters = {}) {
  return Boolean(
    filters.difficulty?.length ||
      filters.distanceMin !== null ||
      filters.distanceMax !== null ||
      filters.ascentMin !== null ||
      filters.ascentMax !== null ||
      (filters.sort && filters.sort !== 'date')
  )
}

export function matchesTrackListFilters(track, filters = {}) {
  if (!track) return false

  const levels = Array.isArray(filters.difficulty) ? filters.difficulty : []
  if (levels.length && !levels.includes(track.difficultyLevel)) return false

  const distance = Number(track.distanceKm) || 0
  if (
    filters.distanceMin !== null &&
    filters.distanceMin !== undefined &&
    distance < filters.distanceMin
  ) {
    return false
  }
  if (
    filters.distanceMax !== null &&
    filters.distanceMax !== undefined &&
    distance > filters.distanceMax
  ) {
    return false
  }

  const ascent = Number(track.ascentM) || 0
  if (
    filters.ascentMin !== null &&
    filters.ascentMin !== undefined &&
    ascent < filters.ascentMin
  ) {
    return false
  }
  if (
    filters.ascentMax !== null &&
    filters.ascentMax !== undefined &&
    ascent > filters.ascentMax
  ) {
    return false
  }

  return true
}

// Сортировка по баллу. Треки без оценки всегда в конце — и при возрастании,
// и при убывании, чтобы «пустые» строки не лезли вперёд сложных.
export function sortTracksByDifficulty(tracks, direction = 'asc') {
  const descending = direction === 'desc'

  return [...(Array.isArray(tracks) ? tracks : [])]
    .map((track, index) => ({
      track,
      index,
      score: finiteOrNull(track?.difficultyScore)
    }))
    .sort((a, b) => {
      if (a.score === null && b.score === null) return a.index - b.index
      if (a.score === null) return 1
      if (b.score === null) return -1

      const diff = descending ? b.score - a.score : a.score - b.score

      return diff || a.index - b.index
    })
    .map((item) => item.track)
}

// Фильтр списка и сортировка по сложности. Без difficulty-сортировки порядок
// остаётся тем, что передал вызывающий (обычно уже по дате)
export function applyTrackListFilters(tracks, filters = {}) {
  const list = (Array.isArray(tracks) ? tracks : []).filter((track) =>
    matchesTrackListFilters(track, filters)
  )

  if (filters.sort === 'difficulty_asc') return sortTracksByDifficulty(list, 'asc')
  if (filters.sort === 'difficulty_desc') return sortTracksByDifficulty(list, 'desc')

  return list
}
