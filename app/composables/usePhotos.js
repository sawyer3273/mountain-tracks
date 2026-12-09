import { isUnauthorized, toMessage } from '~/utils/trackApi'

// Фотографии текущего пользователя: страница «Фото», маркеры на картах и блок
// фото на странице трека. Состояние общее (useState), поэтому загруженные фото
// сразу видны во всех компонентах, а запрос к серверу делается один раз.
export function usePhotos() {
  const photos = useState('photos:list', () => [])
  const groups = useState('photos:groups', () => [])
  const isLoading = useState('photos:loading', () => false)
  const hasLoaded = useState('photos:loaded', () => false)
  const errorMessage = useState('photos:error', () => '')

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

      // Гостю фото не показываем — вместо ошибки довольно приглашения войти
      if (!isUnauthorized(error)) {
        errorMessage.value = toMessage(error, 'Не удалось загрузить фотографии')
      }
    } finally {
      isLoading.value = false
    }
  }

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
    removePhoto,
    renameGroup,
    convertGroupToTrack
  }
}
