import { estimateCalories, roundKcal } from '#shared/utils/trackCalories'
import { useProfile } from '~/composables/useProfile'

// Калории — всегда оценка, поэтому и в интерфейсе «≈», и подсказка про формулу
export const KCAL_HINT =
  'Оценка по формуле ACSM, точность ±20–30%, зависит от веса, рюкзака и рельефа'

// Калории трека считаем по сохранённым длине, набору высоты и времени в движении,
// а вес берём из профиля: после смены веса оценка пересчитывается сама.
// Формула аддитивна по участкам, поэтому пересчёт по суммарным метрикам даёт то же
// значение, что и расчёт по каждому участку при загрузке трека на сервере.
// Подпись общая для карточки трека, списка треков и 3D-обзора
export function useTrackKcal() {
  const { weightKg } = useProfile()
  const kcalFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

  // Число калорий или null: без веса в профиле их не посчитать
  function trackKcal(track) {
    if (!weightKg.value || !track) return null

    const estimate = estimateCalories({
      distanceKm: track.distanceKm,
      ascentM: track.ascentM,
      movingTimeMin: track.movingTimeMin,
      weightKg: weightKg.value
    })

    return estimate ? roundKcal(estimate.total) : null
  }

  // Готовая подпись «≈ 640 ккал»; пустая строка — калории показать нечем
  function formatKcal(track) {
    const kcal = trackKcal(track)

    return kcal === null ? '' : `≈ ${kcalFormat.format(kcal)} ккал`
  }

  return { trackKcal, formatKcal }
}
