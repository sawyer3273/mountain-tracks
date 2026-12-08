// Вес для оценки калорий: необязательное поле профиля. Границы общие для клиента
// и сервера — форма проверяет ввод до отправки, сервер повторяет проверку.
export const WEIGHT_MIN_KG = 30
export const WEIGHT_MAX_KG = 250
export const WEIGHT_INVALID_MESSAGE = `Вес: число от ${WEIGHT_MIN_KG} до ${WEIGHT_MAX_KG} кг`

// Пустое значение — «вес не указан» (null), некорректное — NaN
export function parseWeightKg(value) {
  if (value === null || value === undefined) return null

  const text = typeof value === 'string' ? value.trim().replace(',', '.') : value
  if (text === '') return null

  const weight = Number(text)
  if (!Number.isFinite(weight)) return Number.NaN
  if (weight < WEIGHT_MIN_KG || weight > WEIGHT_MAX_KG) return Number.NaN

  // Храним с точностью до 100 г: в файле не нужны длинные хвосты float
  return Math.round(weight * 10) / 10
}

// Вес из профиля для расчётов: null, если он не указан или вне диапазона
export function profileWeightKg(value) {
  const weight = Number(value)

  return Number.isFinite(weight) && weight >= WEIGHT_MIN_KG && weight <= WEIGHT_MAX_KG ? weight : null
}
