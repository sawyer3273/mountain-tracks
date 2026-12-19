// Помощники карточек показателей на странице трека: шкала сложности,
// положение маркера и форматирование чисел. Без DOM — модуль годится для
// серверного рендера и обычных Node-тестов.

// Относительный путь: модуль импортируют и Node-тесты, где алиас #shared
// из Nuxt не разрешается
import { DIFFICULTY_LEVELS } from '../../shared/utils/trackDifficulty.js'

const THIN_SPACE = '\u202F'
const decimalFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const wholeFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null

  const number = Number(value)

  return Number.isFinite(number) ? number : null
}

// Intl в русской локали разделяет разряды NBSP; заменяем на тонкий пробел,
// чтобы разряды не рвались при переносе и выглядели одинаково во всех браузерах
export function formatMetricNumber(value, { whole = false } = {}) {
  const number = finiteNumber(value)
  if (number === null) return null

  return (whole ? wholeFormatter : decimalFormatter)
    .format(number)
    .replace(/\u00A0/g, THIN_SPACE)
}

export function formatMetricValue(value, unit, options = {}) {
  const text = formatMetricNumber(value, options)
  if (text === null) return null

  return unit ? `${text} ${unit}` : text
}

export function formatMetricPercent(value) {
  const text = formatMetricNumber(value)

  return text === null ? null : `${text}%`
}

export function formatDurationMinutes(value) {
  const minutes = finiteNumber(value)
  if (minutes === null || minutes <= 0) return null

  const total = Math.round(minutes)
  if (!(total > 0)) return null

  const hours = Math.floor(total / 60)
  const rest = total % 60
  const parts = []
  if (hours > 0) parts.push(`${formatMetricNumber(hours, { whole: true })} ч`)
  if (rest > 0) parts.push(`${formatMetricNumber(rest, { whole: true })} мин`)

  return parts.join(' ')
}

// Склонение слова «балл» по показанному числу: у дробных всегда «балла»
// (17,1 балла), у целых — по правилам русского языка
export function formatScoreWord(score) {
  const value = finiteNumber(score)
  if (value === null) return 'баллов'

  const rounded = Math.round(value * 10) / 10
  if (Math.abs(rounded - Math.round(rounded)) > 1e-9) return 'балла'

  const absolute = Math.abs(Math.round(rounded))
  const lastTwo = absolute % 100
  const last = absolute % 10
  if (lastTwo < 11 || lastTwo > 14) {
    if (last === 1) return 'балл'
    if (last >= 2 && last <= 4) return 'балла'
  }

  return 'баллов'
}

// Шкала уровней: сегменты в порядке DIFFICULTY_LEVELS. Верхняя граница
// последнего открытого уровня — продолжение предыдущего шага, чтобы маркер
// «Очень сложного» не упирался в край сразу после 35 баллов
export function buildDifficultyScale(levels = DIFFICULTY_LEVELS) {
  const thresholds = levels
    .map((level) => finiteNumber(level.maxScore))
    .filter((value) => value !== null)
  const lastThreshold = thresholds.length ? thresholds[thresholds.length - 1] : 0
  const prevThreshold = thresholds.length > 1 ? thresholds[thresholds.length - 2] : 0
  const lastLevel = levels[levels.length - 1]
  const hasOpenLast = Boolean(lastLevel) && finiteNumber(lastLevel.maxScore) === null
  const max = Math.max(
    lastThreshold + (hasOpenLast ? Math.max(lastThreshold - prevThreshold, 1) : 0),
    1
  )

  let from = 0
  const segments = levels.map((level) => {
    const limit = finiteNumber(level.maxScore)
    const to = limit === null ? max : Math.min(limit, max)
    const segment = {
      key: level.key,
      label: level.label,
      width: Math.max(to - from, 0)
    }

    from = Math.max(from, to)

    return segment
  })

  return { max, segments }
}

// Положение маркера на шкале в процентах; за края шкалы маркер не выходит
export function difficultyMarkerPercent(score, max) {
  const value = finiteNumber(score)
  const limit = finiteNumber(max)
  if (value === null || limit === null || limit <= 0) return null

  return Math.min(100, Math.max(0, (value / limit) * 100))
}
