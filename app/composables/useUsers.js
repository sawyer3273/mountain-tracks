import { fetchTracks, isUnauthorized, toMessage } from '~/utils/trackApi'

// Пользователи сервера и их треки: по клику на имя в блоке справа
// все треки этого человека загружаются на карту.
export function useUsers() {
  const users = useState('users:list', () => [])
  const isLoadingUsers = useState('users:loading', () => false)
  // Список уже запрашивали: до первого ответа не показываем «никого нет»
  const hasLoadedUsers = useState('users:loaded', () => false)
  const usersError = useState('users:error', () => '')

  // Кого сейчас показываем на карте и какие его треки уже загружены
  const activeUserId = useState('users:active-id', () => null)
  const activeTracks = useState('users:active-tracks', () => [])
  const isLoadingTracks = useState('users:active-loading', () => false)
  const activeTracksError = useState('users:active-error', () => '')
  // Кого показывали до входа в «Все треки»: при возврате к трекам пользователя
  // его треки откроются снова, хотя в обзоре всех выбор был скрыт
  const rememberedUserId = useState('users:remembered-id', () => null)

  // Ключ кэша общий с AuthBar: лишнего запроса не будет
  const { data: session } = useFetch('/api/auth/me', { key: 'auth-session' })
  const currentUserId = computed(() => session.value?.user?.id ?? null)

  const activeUser = computed(
    () => users.value.find((user) => user.id === activeUserId.value) ?? null
  )

  // На карте показан другой человек: его треки не должны смешиваться со своими,
  // поэтому на это время свои линии и свои точки теплового слоя прячутся
  const isOtherUserActive = computed(
    () => Boolean(activeUserId.value) && activeUserId.value !== currentUserId.value
  )

  // Свои треки: их число показываем в списке и обновляем после загрузки и удаления
  const ownTracks = useState('tracks:list', () => [])

  async function loadUsers() {
    if (isLoadingUsers.value) return

    isLoadingUsers.value = true
    usersError.value = ''

    try {
      const { users: list } = await $fetch('/api/users')
      users.value = Array.isArray(list) ? list : []
    } catch (error) {
      users.value = []

      // Список открыт и без входа: 401 здесь — только рассинхрон сессии,
      // вместо ошибки довольно пустого списка
      if (!isUnauthorized(error)) {
        usersError.value = toMessage(error, 'Не удалось загрузить список пользователей')
      }
    } finally {
      isLoadingUsers.value = false
      hasLoadedUsers.value = true
    }
  }

  // Треки выбранного пользователя: метаданные списком + готовые точки на каждый трек
  async function loadUserTracks(userId) {
    isLoadingTracks.value = true
    activeTracksError.value = ''

    try {
      const list = await fetchTracks(
        `/api/users/${userId}/tracks`,
        (meta) =>
          meta.ownerId
            ? `/api/users/${encodeURIComponent(meta.ownerId)}/tracks/${encodeURIComponent(meta.id)}/points`
            : `/api/users/${encodeURIComponent(userId)}/tracks/${encodeURIComponent(meta.id)}/points`
      )

      // Пока грузили, выбор мог смениться — устаревший ответ на карту не пускаем
      if (activeUserId.value !== userId) return false

      // У своих строк выбранного человека владелец — он сам: по нему скачивание
      // чужого трека берёт открытый адрес /api/users/:id/tracks/:trackId.
      // У треков участия владельца уже принёс сервер — его не подменяем, иначе
      // автор в списке и точки трека указывали бы не на того человека
      activeTracks.value = list.map((track) => ({
        ...track,
        ownerId: track.ownerId || userId
      }))

      return true
    } catch (error) {
      if (activeUserId.value !== userId) return false

      activeTracks.value = []

      if (isUnauthorized(error)) {
        activeUserId.value = null
      } else {
        activeTracksError.value = toMessage(error, 'Не удалось загрузить треки пользователя')
      }

      return false
    } finally {
      if (activeUserId.value === userId) isLoadingTracks.value = false
    }
  }

  function resetActiveUser() {
    activeUserId.value = null
    activeTracks.value = []
    activeTracksError.value = ''
    isLoadingTracks.value = false
  }

  // Скрыли пользователя вручную или вышли из аккаунта — запомненный больше не нужен
  function clearActiveUser() {
    resetActiveUser()
    rememberedUserId.value = null
  }

  // Вход в «Все треки»: выбранного человека убираем с карты, но запоминаем —
  // возврат к «Трекам пользователя» покажет его треки снова
  function suspendActiveUser() {
    rememberedUserId.value = activeUserId.value ?? null
    resetActiveUser()
  }

  // Возврат из «Всех треков»: запомненного пользователя отдаём один раз.
  // Если за время обзора уже выбрали другого, запомненный не нужен
  function takeRememberedUserId() {
    const id = rememberedUserId.value

    rememberedUserId.value = null

    return activeUserId.value ? '' : id ?? ''
  }

  // Публичная ссылка /map?user=<username> приносит username, а карта работает с id:
  // ищем человека в уже загруженном списке, при необходимости догружаем его
  async function resolveUserForTracks(user) {
    if (!user) return null

    const direct = user.id ? users.value.find((item) => item.id === user.id) : null
    if (direct) return direct

    const wanted = String(user.username || user.id || '').trim().toLowerCase()

    if (wanted) {
      if (!hasLoadedUsers.value && !isLoadingUsers.value) await loadUsers()

      const found = users.value.find(
        (item) =>
          String(item.username || '').toLowerCase() === wanted ||
          String(item.id || '') === String(user.id || '')
      )
      if (found) return found
    }

    return user.id ? { id: user.id, username: user.username || user.id } : null
  }

  // Повторный клик по тому же имени убирает треки с карты
  async function showUserTracks(user) {
    const target = await resolveUserForTracks(user)
    if (!target?.id) return false

    if (activeUserId.value === target.id) {
      clearActiveUser()

      return true
    }

    activeUserId.value = target.id
    activeTracks.value = []

    const loaded = await loadUserTracks(target.id)
    // Ошибку отдаём только если этот пользователь ещё выбран: пока грузили,
    // могли выбрать другого или вернуться в обзор всех треков
    if (!loaded && activeUserId.value === target.id) activeUserId.value = null

    return loaded
  }

  // Список грузим только после монтирования: на сервере он не нужен, а если начать
  // загрузку раньше, разметка панели не совпадёт с серверной при гидрации.
  // Список открыт всем: гость выбирает по нему, чьи треки смотреть
  onMounted(() => {
    loadUsers()
  })

  watch(currentUserId, (id) => {
    // Вышли из аккаунта: свои треки с карты убираем, а список пользователей
    // оставляем — он публичный, и гостю по нему выбирать чужие треки
    if (!id) {
      clearActiveUser()

      return
    }

    loadUsers()
  })

  // Загрузили или удалили свой трек — число треков в списке изменилось.
  // Если на карте показаны треки этого же пользователя, перечитываем и их
  watch(
    () => ownTracks.value.length,
    () => {
      if (!currentUserId.value) return

      loadUsers()

      if (activeUserId.value && activeUserId.value === currentUserId.value) {
        loadUserTracks(activeUserId.value)
      }
    }
  )

  return {
    users: readonly(users),
    isLoadingUsers: readonly(isLoadingUsers),
    hasLoadedUsers: readonly(hasLoadedUsers),
    usersError: readonly(usersError),
    activeUser,
    isOtherUserActive,
    activeUserId: readonly(activeUserId),
    activeTracks: readonly(activeTracks),
    isLoadingTracks: readonly(isLoadingTracks),
    activeTracksError: readonly(activeTracksError),
    currentUserId,
    loadUsers,
    showUserTracks,
    clearActiveUser,
    suspendActiveUser,
    takeRememberedUserId
  }
}
