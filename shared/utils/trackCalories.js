// Оценка сожжённых калорий по формуле ACSM для ходьбы — общая математика клиента
// и сервера: сервер считает калории при загрузке трека по участкам между точками,
// клиент пересчитывает оценку по сохранённым метрикам, когда вес в профиле изменился.

// Границы уклона: круче 40% уравнение ходьбы уже не описывает, а на спуске оно
// занижает расход до нуля, поэтому спуск считаем плоским
export const GRADE_MIN = -0.1
export const GRADE_MAX = 0.4
// Выше 100 м/мин (6 км/ч) уравнение ACSM для ходьбы не работает
export const SPEED_MAX_M_MIN = 100
// Расход в покое 3.5 мл/кг/мин; одна «большая калория» — это 5 л кислорода
export const RESTING_VO2 = 3.5
export const KCAL_PER_LITER_O2 = 5
// Правило Нейсмита: 4 км/ч по горизонтали плюс 600 м набора в час
export const NAISMITH_SPEED_KMH = 4
export const NAISMITH_ASCENT_M_PER_HOUR = 600

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

// Уклон участка: доля подъёма, ограниченная разумными пределами.
// dEleM — перепад высоты, dDistM — длина участка
export function gradeRatio(dEleM, dDistM) {
  const distance = Number(dDistM)
  const rise = Number(dEleM)

  if (!(distance > 0) || !(rise > 0)) return 0

  return clamp(rise / distance, GRADE_MIN, GRADE_MAX)
}

// VO2 при ходьбе, мл/кг/мин: 0.1*v + 1.8*v*g + 3.5, где v — м/мин
export function walkingVo2(speedMPerMin, grade) {
  const speed = clamp(Number(speedMPerMin) || 0, 0, SPEED_MAX_M_MIN)

  return 0.1 * speed + 1.8 * speed * grade + RESTING_VO2
}

// Ккал в минуту: VO2 * вес / 1000 * 5
export function kcalPerMinute(vo2, weightKg) {
  return ((vo2 * Number(weightKg)) / 1000) * KCAL_PER_LITER_O2
}

// Время в пути по правилу Нейсмита — для треков, в которых нет отметок времени
export function naismithMinutes({ distanceKm, ascentM } = {}) {
  const distance = Number(distanceKm) > 0 ? Number(distanceKm) : 0
  const ascent = Number(ascentM) > 0 ? Number(ascentM) : 0

  return (distance / NAISMITH_SPEED_KMH) * 60 + (ascent / NAISMITH_ASCENT_M_PER_HOUR) * 60
}

// Оценка по суммарным метрикам трека: средняя скорость и средний уклон.
// Калории пропорциональны весу, поэтому после смены веса в профиле их достаточно
// пересчитать по сохранённым distanceKm/ascentM/movingTimeMin.
// Возвращает { total, active, movingTimeMin } или null, если данных не хватает:
// total — всего (с обменом покоя), active — только расход на движение
export function estimateCalories({ distanceKm, ascentM, movingTimeMin, weightKg } = {}) {
  const weight = Number(weightKg)
  const distance = Number(distanceKm)

  if (!(weight > 0)) return null
  if (!(distance > 0)) return null

  // Времени в метаданных может не быть (треки прошлой версии) — берём Нейсмита
  const minutes =
    Number(movingTimeMin) > 0 ? Number(movingTimeMin) : naismithMinutes({ distanceKm, ascentM })

  if (!(minutes > 0)) return null

  const distanceM = distance * 1000
  const vo2 = walkingVo2(distanceM / minutes, gradeRatio(ascentM, distanceM))
  const total = kcalPerMinute(vo2, weight) * minutes
  const resting = kcalPerMinute(RESTING_VO2, weight) * minutes

  return { total, active: Math.max(0, total - resting), movingTimeMin: minutes }
}

// Калории — всегда оценка, поэтому округляем до 10 ккал
export function roundKcal(value) {
  const number = Number(value)

  return Number.isFinite(number) && number > 0 ? Math.round(number / 10) * 10 : 0
}
