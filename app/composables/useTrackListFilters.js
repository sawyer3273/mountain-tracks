import { parseTrackListFilters } from '#shared/utils/trackDifficulty'

// Фильтры списка треков на карте и в 3D-обзоре. Храним их в адресе
// (?difficulty=easy,hard&sort=difficulty_desc), чтобы ссылкой можно было
// поделиться, а переключение 2D/3D не теряло выбранные уровни
export function useTrackListFilters() {
  const route = useRoute()
  const router = useRouter()
  const initial = parseTrackListFilters(route.query)
  const levels = ref(initial.difficulty)
  const sort = ref(initial.sort)
  const filters = computed(() => ({ difficulty: levels.value, sort: sort.value }))

  function sameLevels(a, b) {
    return a.length === b.length && a.every((value, index) => value === b[index])
  }

  function syncToRoute() {
    const current = parseTrackListFilters(route.query)
    if (sameLevels(current.difficulty, levels.value) && current.sort === sort.value) return

    const query = { ...route.query }

    if (levels.value.length) query.difficulty = levels.value.join(',')
    else delete query.difficulty

    if (sort.value && sort.value !== 'date') query.sort = sort.value
    else delete query.sort

    router.replace({ query })
  }

  watch([levels, sort], syncToRoute)

  // Адрес поправили вручную или вернулись кнопкой «назад» — читаем фильтры из него
  watch(
    () => [route.query.difficulty, route.query.sort],
    () => {
      const next = parseTrackListFilters(route.query)
      if (!sameLevels(levels.value, next.difficulty)) levels.value = next.difficulty
      if (sort.value !== next.sort) sort.value = next.sort
    }
  )

  return { levels, sort, filters }
}
