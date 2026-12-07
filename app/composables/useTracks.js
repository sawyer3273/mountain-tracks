import { buildGpx, parseGpx } from '~/utils/gpx'

// Треки хранятся на сервере: список — метаданные из /api/tracks, сами треки — исходный GPX.
// На клиенте к метаданным добавляются разобранные сегменты, чтобы карта и тепловой слой
// работали как раньше. Записи прошлой версии из localStorage предлагаем перенести на сервер.

const LEGACY_STORAGE_KEY = 'mountain-tracks.tracks'
// Сколько GPX-файлов тянем одновременно: треки бывают по несколько мегабайт
const LOAD_CONCURRENCY = 3

function isUnauthorized(error) {
  return (error?.status ?? error?.statusCode) === 401
}

// Серверные ошибки отдаём как { ok: false, message } — текст уже на русском
function toMessage(error, fallback) {
  const message = error?.data?.message

  return typeof message === 'string' && message ? message : fallback
}

// Проверяем данные из localStorage: там может оказаться что угодно
function isStoredTrack(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    Number.isFinite(value.distanceKm) &&
    Number.isFinite(value.ascentM) &&
    Array.isArray(value.segments) &&
    value.segments.every(
      (segment) =>
        Array.isArray(segment) &&
        segment.length > 1 &&
        segment.every((point) => Array.isArray(point) && point.length >= 2)
    )
  )
}

function readLegacyTracks() {
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY)
    if (!raw) return []

    const parsed = JSON.parse(raw)

    return Array.isArray(parsed) ? parsed.filter(isStoredTrack) : []
  } catch {
    return []
  }
}

function persistLegacyTracks(tracks) {
  try {
    if (tracks.length) {
      window.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(tracks))
    } else {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY)
    }
  } catch {
    // Приватный режим или отключённое хранилище — перенос просто не завершится
  }
}

export function useTracks() {
  // Новые треки идут первыми, чтобы свежий трек был виден без прокрутки списка
  const tracks = useState('tracks:list', () => [])
  const selectedId = useState('tracks:selected-id', () => null)
  const errorMessage = useState('tracks:error', () => '')
  const authRequired = useState('tracks:auth-required', () => false)
  const isLoadingList = useState('tracks:loading', () => false)
  const isUploading = useState('tracks:uploading', () => false)
  // Треки прошлой версии из localStorage, ожидающие переноса на сервер
  const legacyTracks = useState('tracks:legacy', () => [])
  const isMigrating = useState('tracks:migrating', () => false)

  const selectedTrack = computed(
    () => tracks.value.find((track) => track.id === selectedId.value) ?? null
  )

  function resetTracks() {
    tracks.value = []
    selectedId.value = null
  }

  // Метаданные с сервера + разобранный GPX: карте нужны именно сегменты
  async function loadTrack(meta) {
    try {
      const gpx = await $fetch(`/api/tracks/${meta.id}`, { responseType: 'text' })
      const { segments, distanceKm, ascentM } = parseGpx(gpx)

      return {
        id: meta.id,
        name: meta.name,
        createdAt: meta.createdAt,
        distanceKm,
        ascentM,
        segments
      }
    } catch {
      // Файл мог не сохраниться или не разобраться: трек остаётся в списке, но без линии
      return {
        id: meta.id,
        name: meta.name,
        createdAt: meta.createdAt,
        distanceKm: Number(meta.lengthKm) || 0,
        ascentM: Number(meta.ascentM) || 0,
        segments: []
      }
    }
  }

  // Загрузка списка при открытии страницы
  async function loadTracks() {
    if (isLoadingList.value) return

    isLoadingList.value = true
    errorMessage.value = ''

    try {
      const { tracks: metas } = await $fetch('/api/tracks')
      const list = Array.isArray(metas) ? metas : []
      const hydrated = new Array(list.length)
      let cursor = 0

      // Файлы тянем небольшими пачками, чтобы не забивать разом сеть и память
      async function worker() {
        while (cursor < list.length) {
          const index = cursor++
          hydrated[index] = await loadTrack(list[index])
        }
      }

      await Promise.all(Array.from({ length: Math.min(LOAD_CONCURRENCY, list.length) }, worker))

      tracks.value = hydrated
      authRequired.value = false

      if (selectedId.value && !tracks.value.some((track) => track.id === selectedId.value)) {
        selectedId.value = null
      }
    } catch (error) {
      if (isUnauthorized(error)) {
        authRequired.value = true
        resetTracks()
      } else {
        errorMessage.value = toMessage(error, 'Не удалось загрузить треки с сервера')
      }
    } finally {
      isLoadingList.value = false
    }
  }

  // Сохраняем файлы пользователя по одному: так понятно, какой именно не сохранился
  async function uploadTracks(payloads) {
    const added = []
    const failed = []

    if (!payloads?.length) return { added, failed }

    isUploading.value = true
    errorMessage.value = ''

    try {
      for (const payload of payloads) {
        try {
          const { track } = await $fetch('/api/tracks', {
            method: 'POST',
            body: {
              name: payload.name,
              gpx: payload.gpx,
              lengthKm: payload.distanceKm,
              ascentM: payload.ascentM
            }
          })

          added.push({
            id: track.id,
            name: track.name,
            createdAt: track.createdAt,
            distanceKm: payload.distanceKm,
            ascentM: payload.ascentM,
            segments: payload.segments
          })
        } catch (error) {
          if (isUnauthorized(error)) authRequired.value = true

          failed.push(`${payload.name} (${toMessage(error, 'не удалось сохранить на сервере')})`)
        }
      }
    } finally {
      isUploading.value = false
    }

    if (added.length) {
      // Внутри пачки порядок файлов сохраняем, поэтому первый файл оказывается сверху
      tracks.value = [...added, ...tracks.value]
      // Показываем первый из только что загруженных треков
      selectedId.value = added[0].id
    }

    return { added, failed }
  }

  async function removeTrack(id) {
    errorMessage.value = ''

    try {
      await $fetch(`/api/tracks/${id}`, { method: 'DELETE' })
    } catch (error) {
      errorMessage.value = toMessage(error, 'Не удалось удалить трек')

      return false
    }

    tracks.value = tracks.value.filter((track) => track.id !== id)

    // Удалили показанный трек — снимаем выбор, карта очищается
    if (selectedId.value === id) {
      selectedId.value = null
    }

    return true
  }

  function selectTrack(id) {
    selectedId.value = tracks.value.some((track) => track.id === id) ? id : null
  }

  // Переносим треки прошлой версии на сервер; перенесённые из localStorage удаляем
  async function migrateLegacyTracks() {
    const pending = legacyTracks.value
    if (isMigrating.value || !pending.length) return { added: 0, failed: 0 }

    isMigrating.value = true
    errorMessage.value = ''

    const moved = []
    const remaining = []

    try {
      for (const legacy of pending) {
        try {
          const { track } = await $fetch('/api/tracks', {
            method: 'POST',
            body: {
              name: legacy.name,
              // В localStorage лежали только сегменты — собираем из них GPX обратно
              gpx: buildGpx(legacy),
              lengthKm: legacy.distanceKm,
              ascentM: legacy.ascentM
            }
          })

          moved.push({
            id: track.id,
            name: track.name,
            createdAt: track.createdAt,
            distanceKm: legacy.distanceKm,
            ascentM: legacy.ascentM,
            segments: legacy.segments
          })
        } catch (error) {
          remaining.push(legacy)

          if (isUnauthorized(error)) {
            authRequired.value = true
            errorMessage.value = 'Войдите, чтобы перенести треки на сервер'
          } else {
            errorMessage.value = toMessage(error, 'Не удалось перенести треки на сервер')
          }
        }
      }
    } finally {
      isMigrating.value = false
    }

    // В localStorage оставляем только то, что перенести не удалось
    legacyTracks.value = remaining
    persistLegacyTracks(remaining)

    if (moved.length) {
      tracks.value = [...moved, ...tracks.value]
      if (!selectedId.value) selectedId.value = moved[0].id
    }

    return { added: moved.length, failed: remaining.length }
  }

  // Список грузим при открытии страницы и перезагружаем при смене пользователя:
  // после выхода чужие треки не должны оставаться на карте
  const { data: session } = useFetch('/api/auth/me', { key: 'auth-session' })

  // immediate: данные о сессии могут быть уже в кэше (после входа) — тогда изменений не будет
  watch(
    session,
    (value) => {
      // Ответа /api/auth/me ещё нет — не показываем «войдите» зря
      if (!value) return

      if (!value.user?.id) {
        authRequired.value = true
        resetTracks()

        return
      }

      loadTracks()
    },
    { immediate: true }
  )

  // Записи прошлой версии читаем один раз на клиенте: localStorage недоступен на сервере
  if (import.meta.client) {
    onMounted(() => {
      legacyTracks.value = readLegacyTracks()
    })
  }

  return {
    tracks: readonly(tracks),
    selectedId: readonly(selectedId),
    selectedTrack,
    errorMessage: readonly(errorMessage),
    authRequired: readonly(authRequired),
    isLoadingList: readonly(isLoadingList),
    isUploading: readonly(isUploading),
    legacyTracks: readonly(legacyTracks),
    isMigrating: readonly(isMigrating),
    loadTracks,
    uploadTracks,
    removeTrack,
    selectTrack,
    migrateLegacyTracks
  }
}
