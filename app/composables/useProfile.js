import { profileWeightKg } from '#shared/utils/profile'
import { profileMapStyle } from '#shared/utils/mapTrackStyle'

// Вес и оформление карты из своего профиля.
// Вес нужен карточкам треков для оценки калорий, цвета и ширина линий — картам.
// Данные берём из того же кэша, что AuthBar и страница профиля: после сохранения
// настроек карточки и карта обновляются без перезагрузки страницы
export function useProfile() {
  const { data } = useFetch('/api/auth/me', { key: 'auth-session' })

  const weightKg = computed(() => profileWeightKg(data.value?.user?.weightKg))
  // У гостя user = null — profileMapStyle вернёт значения по умолчанию
  const mapStyle = computed(() => profileMapStyle(data.value?.user))

  return { weightKg, mapStyle }
}
