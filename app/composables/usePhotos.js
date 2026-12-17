import { isUnauthorized, toMessage } from '~/utils/trackApi'

// Фото пользователя: страница «Фото», маркеры на картах и блок фото на странице
// трека. Состояние общее (useState), поэтому загруженные фото сразу видны во всех
// компонентах, а запрос к серверу делается один раз. Свои снимки требуют сессию,
// а чужие открыты всем — гостю они показываются на карте, как и чужие треки
export function usePhotos() {
  const photos = useState('photos:list', () => [])
  const groups = useState('photos:groups', () => [])
  const isLoading = useState('photos:loading', () => false)
  const hasLoaded = useState('photos:loaded', () => false)
  const errorMessage = useState('photos:error', () => '')

  // Фото того, чьи треки сейчас открыты на карте: по умолчанию свои, а если в блоке
  // справа выбран другой человек — его. Страница «Фото» и блок «Фото» трека всегда
  // работают со своими снимками (photos/groups выше)
  const viewedUserId = useState('photos:viewed-id', () => null)
  const viewedPhotos = useState('photos:viewed-list', () => [])
  const viewedGroups = useState('photos:viewed-groups', () => [])
  // Загруженные снимки по людям: у пользователя может не быть фото, поэтому отметка
  // «загружено» отдельная, а не по длине списка. Кэш нужен, чтобы при возврате к
  // выбранному человеку (например, из «Всех треков») снимки встали сразу, без запроса
  const viewedCache = useState('photos:viewed-cache', () => ({}))
  const isLoadingViewed = useState('photos:viewed-loading', () => false)

  // Ключ кэша общий с AuthBar: лишнего запроса не будет
  const { data: session } = useFetch('/api/auth/me', { key: 'auth-session' })
  const currentUserId = computed(() => session.value?.user?.id ?? null)

  async function loadPhotos({ force = false } = {}) {
    if (!currentUserId.value) {
      photos.value = []
      groups.value = []
      hasLoaded.value = false

      return
    }

    if (isLoading.value) return
    if (hasLoaded.value && !force) return

    isLoading.value = true
    errorMessage.value = ''

    try {
      const data = await $fetch('/api/photos')

      photos.value = Array.isArray(data?.photos) ? data.photos : []
      groups.value = Array.isArray(data?.groups) ? data.groups : []
      hasLoaded.value = true
    } catch (error) {
      photos.value = []
      groups.value = []

      // Своих фото у гостя нет: 401 здесь — не ошибка, а пустой список
      if (!isUnauthorized(error)) {
        errorMessage.value = toMessage(error, 'Не удалось загрузить фотографии')
      }
    } finally {
      isLoading.value = false
    }
  }

  // Снимки другого пользователя: читаем один раз на человека и держим в общем
  // состоянии — карта и 3D-обзор берут их оттуда же. null — снова свои фото
  async function loadViewedPhotos(userId) {
    const id = userId ? String(userId) : null

    // Выбрали другого — прежние маркеры сразу убираем, чтобы чужие фото не мигали;
    // если этот человек уже загружен раньше, его снимки возвращаем из кэша сразу
    if (viewedUserId.value !== id) {
      viewedUserId.value = id

      const cached = id ? viewedCache.value[id] : null

      viewedPhotos.value = cached?.photos ?? []
      viewedGroups.value = cached?.groups ?? []
    }

    if (!id) return
    if (viewedCache.value[id] || isLoadingViewed.value) return

    isLoadingViewed.value = true

    try {
      const data = await $fetch(`/api/users/${encodeURIComponent(id)}/photos`)
      const photos = Array.isArray(data?.photos) ? data.photos : []
      const groups = Array.isArray(data?.groups) ? data.groups : []

      // Пока грузили, могли выбрать другого — данные кладём в кэш, а на карту
      // отдаём только если этот человек всё ещё выбран
      viewedCache.value = { ...viewedCache.value, [id]: { photos, groups } }

      if (viewedUserId.value !== id) return

      viewedPhotos.value = photos
      viewedGroups.value = groups
    } catch {
      // Чужие фото — не критично: треки на карте останутся, снимков просто не будет
      if (viewedUserId.value === id) {
        viewedPhotos.value = []
        viewedGroups.value = []
      }
    } finally {
      isLoadingViewed.value = false

      // Пока грузили, выбрали другого — его снимки догружаем сразу, иначе карта
      // осталась бы без фото до следующего переключения
      const actual = viewedUserId.value

      if (actual && actual !== id && !viewedCache.value[actual]) loadViewedPhotos(actual)
    }
  }

  // Снимки и группы того, чьи треки показаны: свои или выбранного человека
  const activePhotos = computed(() => (viewedUserId.value ? viewedPhotos.value : photos.value))
  const activeGroups = computed(() => (viewedUserId.value ? viewedGroups.value : groups.value))
  const placedActivePhotos = computed(() =>
    activePhotos.value.filter((photo) => photo.lat !== null && photo.lng !== null)
  )

  function photosOfActiveTrack(trackId) {
    if (!trackId) return []

    return activePhotos.value.filter((photo) => photo.trackId === trackId)
  }

  function photosOfActiveGroup(groupId) {
    if (!groupId) return []

    return activePhotos.value.filter((photo) => photo.groupId === groupId)
  }

  // Выбор человека в блоке справа переключает и фото на карте. Следим здесь, чтобы
  // каждый вид карты не повторял этот переход своим кодом
  const { activeUserId, isOtherUserActive } = useUsers()

  watch(
    () => (isOtherUserActive.value ? activeUserId.value : null),
    (id) => {
      loadViewedPhotos(id)
    },
    { immediate: true }
  )

  // Свои снимки с координатами: по ним строятся маркеры на карте
  const placedPhotos = computed(() =>
    photos.value.filter((photo) => photo.lat !== null && photo.lng !== null)
  )
  // «Без места»: у снимка нет координат — пользователь ставит маркер сам
  const unplacedPhotos = computed(() =>
    photos.value.filter((photo) => photo.lat === null || photo.lng === null)
  )

  function photosOfTrack(trackId) {
    if (!trackId) return []

    return photos.value.filter((photo) => photo.trackId === trackId)
  }

  function photosOfGroup(groupId) {
    if (!groupId) return []

    return photos.value.filter((photo) => photo.groupId === groupId)
  }

  function groupOf(groupId) {
    if (!groupId) return null

    return groups.value.find((group) => group.id === groupId) ?? null
  }

  // Один файл — один запрос: так виден прогресс по каждому фото, а сервер
  // принимает до 20 файлов и умеет отвечать по каждому отдельно
  function uploadOne(file, onProgress) {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest()
      const form = new FormData()

      form.append('photos', file, file.name || 'photo')

      xhr.open('POST', '/api/photos')
      xhr.responseType = 'json'

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total)
      }

      xhr.onload = () => {
        const payload = xhr.response

        if (xhr.status >= 200 && xhr.status < 300 && Array.isArray(payload?.results)) {
          resolve(payload.results[0] ?? { fileName: file.name, ok: false, message: 'Нет ответа по файлу' })

          return
        }

        resolve({
          fileName: file.name,
          ok: false,
          message: payload?.message
            || (xhr.status === 401 ? 'Требуется вход' : 'Не удалось загрузить фото')
        })
      }

      xhr.onerror = () => resolve({ fileName: file.name, ok: false, message: 'Нет связи с сервером' })
      xhr.ontimeout = () => resolve({ fileName: file.name, ok: false, message: 'Сервер не ответил вовремя' })

      xhr.send(form)
    })
  }

  // Загрузка по очереди: память не забивается пачкой тяжёлых снимков, а прогресс
  // показывается по каждому файлу. После — обновляем список с привязками
  async function uploadFiles(fileList, onProgress) {
    const files = [...(fileList ?? [])]
    const results = []

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]

      onProgress?.({ index, total: files.length, fileName: file.name, ratio: 0 })

      const result = await uploadOne(file, (ratio) =>
        onProgress?.({ index, total: files.length, fileName: file.name, ratio })
      )

      results.push(result)
    }

    await loadPhotos({ force: true })

    return results
  }

  async function updatePhoto(id, patch) {
    await $fetch(`/api/photos/${id}`, { method: 'PATCH', body: patch })
    await loadPhotos({ force: true })
  }

  // Треки рядом с точкой — список для ручного выбора привязки в редакторе фото.
  // Радиус по умолчанию 5 км, текущая привязка добавляется, даже если она дальше:
  // иначе в списке не было бы выбранного значения. Ответ: { radiusM, tracks }
  async function findTracksNear(lat, lng, { include = null, radius = null } = {}) {
    const query = { lat, lng }

    if (include) query.include = include
    if (radius) query.radius = radius

    const data = await $fetch('/api/tracks/nearby', { query })

    return {
      radiusM: Number.isFinite(data?.radiusM) ? data.radiusM : 5000,
      tracks: Array.isArray(data?.tracks) ? data.tracks : []
    }
  }

  async function removePhoto(id) {
    await $fetch(`/api/photos/${id}`, { method: 'DELETE' })
    await loadPhotos({ force: true })
  }

  async function renameGroup(id, name) {
    await $fetch(`/api/photo-groups/${id}`, { method: 'PATCH', body: { name } })
    await loadPhotos({ force: true })
  }

  async function convertGroupToTrack(id) {
    const data = await $fetch(`/api/photo-groups/${id}/convert-to-track`, { method: 'POST' })

    await loadPhotos({ force: true })

    return data?.track ?? null
  }

  return {
    photos,
    groups,
    isLoading,
    hasLoaded,
    errorMessage,
    currentUserId,
    placedPhotos,
    unplacedPhotos,
    loadPhotos,
    photosOfTrack,
    photosOfGroup,
    groupOf,
    uploadFiles,
    updatePhoto,
    findTracksNear,
    removePhoto,
    renameGroup,
    convertGroupToTrack,
    // Снимки того, чьи треки открыты на карте: свои или выбранного пользователя
    viewedUserId,
    isLoadingViewed,
    loadViewedPhotos,
    activePhotos,
    activeGroups,
    placedActivePhotos,
    photosOfActiveTrack,
    photosOfActiveGroup
  }
}
