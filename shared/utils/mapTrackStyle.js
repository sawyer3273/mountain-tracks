// Оформление линий треков на карте, которое пользователь задаёт в настройках
// профиля: цвет выбранного трека, цвет остальных треков и ширина линии.
// Модуль общий для формы настроек, серверных проверок и отрисовки на картах,
// чтобы значения по умолчанию и границы не расходились.
export const MAP_TRACK_SELECTED_COLOR_DEFAULT = '#d9480f'
export const MAP_TRACK_OTHER_COLOR_DEFAULT = '#2b6cb0'
export const MAP_TRACK_WIDTH_DEFAULT = 4
export const MAP_TRACK_WIDTH_MIN = 1
export const MAP_TRACK_WIDTH_MAX = 10
export const MAP_COLOR_INVALID_MESSAGE = 'Цвет: значение вида #rrggbb'
export const MAP_TRACK_WIDTH_INVALID_MESSAGE =
  `Ширина линии: целое число от ${MAP_TRACK_WIDTH_MIN} до ${MAP_TRACK_WIDTH_MAX}`

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i

export function isValidMapColor(value) {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim())
}

// Цвет приходит из формы как #RRGGBB: к нижнему регистру и проверка формата.
// Некорректное и пустое значение заменяется запасным цветом
export function normalizeMapColor(value, fallback = MAP_TRACK_SELECTED_COLOR_DEFAULT) {
  return isValidMapColor(value) ? value.trim().toLowerCase() : fallback
}

// Ширина линии: целое число в допустимых границах, иначе NaN (как parseWeightKg)
export function parseMapTrackWidth(value) {
  if (value === null || value === undefined || value === '') return Number.NaN
  if (typeof value === 'boolean') return Number.NaN
  const width = Number(typeof value === 'string' ? value.trim().replace(',', '.') : value)

  if (!Number.isFinite(width) || !Number.isInteger(width)) return Number.NaN
  if (width < MAP_TRACK_WIDTH_MIN || width > MAP_TRACK_WIDTH_MAX) return Number.NaN

  return width
}

export function profileMapTrackWidth(value) {
  const width = parseMapTrackWidth(value)

  return Number.isNaN(width) ? MAP_TRACK_WIDTH_DEFAULT : width
}

// Оформление из профиля: всё пустое и некорректное заменяется значениями по
// умолчанию, поэтому старые аккаунты и гости видят привычный вид карты
export function profileMapStyle(user) {
  return {
    selectedColor: normalizeMapColor(user?.mapSelectedColor, MAP_TRACK_SELECTED_COLOR_DEFAULT),
    otherColor: normalizeMapColor(user?.mapOtherColor, MAP_TRACK_OTHER_COLOR_DEFAULT),
    width: profileMapTrackWidth(user?.mapTrackWidth)
  }
}

// Ширины линий 2D-карты от заданной ширины выбранного трека: остальные тоньше,
// чтобы выбранный читался поверх. При значении по умолчанию (4 px) получаются
// прежние 4 и 3 px
export function mapTrackWeights(width) {
  const value = profileMapTrackWidth(width)

  return {
    selected: value,
    other: Math.max(1, value - 1)
  }
}

// Стили линий для карты (/map): и в разделе «Треки», и в обзоре «Все треки».
// Выбранный трек — один (открытый в списке, кликом по линии или ссылкой): он цветом
// выбранного трека и толще. Все остальные треки, свои и чужие, — цветом «остальных»
export function mapTrackLineStyles(style) {
  const selectedColor = normalizeMapColor(style?.selectedColor, MAP_TRACK_SELECTED_COLOR_DEFAULT)
  const otherColor = normalizeMapColor(style?.otherColor, MAP_TRACK_OTHER_COLOR_DEFAULT)
  const weights = mapTrackWeights(style?.width)

  return {
    selected: { color: selectedColor, weight: weights.selected, opacity: 0.9 },
    other: { color: otherColor, weight: weights.other, opacity: 0.85 }
  }
}

// Во сколько раз ширина из профиля отличается от базовой (4 px): 3D-линии заданы
// в своих пикселях (свечение, обводка, линия), их ширины умножаются на этот масштаб
export function mapTrackWidthScale(width) {
  return profileMapTrackWidth(width) / MAP_TRACK_WIDTH_DEFAULT
}
