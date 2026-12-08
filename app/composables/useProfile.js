import { profileWeightKg } from '#shared/utils/profile'

// Вес из своего профиля — нужен карточкам треков для оценки калорий.
// Данные берём из того же кэша, что AuthBar и страница профиля: после сохранения
// веса карточки пересчитываются без перезагрузки страницы
export function useProfile() {
  const { data } = useFetch('/api/auth/me', { key: 'auth-session' })

  const weightKg = computed(() => profileWeightKg(data.value?.user?.weightKg))

  return { weightKg }
}
