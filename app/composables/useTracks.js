import { buildGpx } from '~/utils/gpx'
import {
  deleteTrack,
  downloadTrackGpx,
  fetchTracks,
  isUnauthorized,
  renameTrack as renameTrackRequest,
  toMessage,
  trackFromMeta
} from '~/utils/trackApi'
import { decimateSegments, trackPointStep } from '~/utils/trackPoints'

// Треки хранятся на сервере: список — метаданные из /api/tracks, точки для карты —
// из /api/tracks/:id/points (сервер отдаёт их сжатыми и уже прореженными).
// Записи прошлой версии из localStorage предлагаем перенести на сервер.

const LEGACY_STORAGE_KEY = 'mountain-tracks.tracks'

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
  // После изменения треков пересчитываем достижения и показываем новые тосты
  const { loadMyBadges } = useMyBadges()
  const refreshBadges = () => loadMyBadges({ force: true })
  const selectedId = useState('tracks:selected-id', () => null)
  const errorMessage = useState('tracks:error', () => '')
  // Нет сессии — гость: своих треков у него нет, загрузка, правка и поиск по всей базе
  // ему недоступны. Чужие треки при этом смотреть можно: их грузит блок «Пользователи»
  const authRequired = useState('tracks:auth-required', () => false)
  const isLoadingList = useState('tracks:loading', () => false)
  const isUploading = useState('tracks:uploading', () => false)
  // Треки прошлой версии из localStorage, ожидающие переноса на сервер
  const legacyTracks = useState('tracks:legacy', () => [])
  const isMigrating = useState('tracks:migrating', () => false)

  const selectedTrack = computed(
    () => tracks.value.find((track) => track.id === selectedId.value) ?? null
  )

  // Шаг прореживания точек читаем один раз в setup: настройка приходит из runtimeConfig
  // и на ходу не меняется. Нужен только для треков прошлой версии — точки с сервера
  // приходят уже прореженными
  const pointStep = trackPointStep()

  function resetTracks() {
    tracks.value = []
    selectedId.value = null
  }

  // Загрузка списка при открытии страницы
  async function loadTracks() {
    if (isLoadingList.value) return

    isLoadingList.value = true
    errorMessage.value = ''

    try {
      tracks.value = await fetchTracks(
        '/api/tracks',
        (meta) =>
          meta.ownerId
            ? `/api/users/${encodeURIComponent(meta.ownerId)}/tracks/${encodeURIComponent(meta.id)}/points`
            : `/api/tracks/${meta.id}/points`
      )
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
            // Метрики (длина, набор высоты, время, калории) сервер считает сам по GPX,
            // дату похода тоже определяет он; startedAt приходит, только если дату
            // поправили в форме (тогда источник даты — "manual")
            body: { name: payload.name, gpx: payload.gpx, startedAt: payload.startedAt }
          })

          // Длину и набор высоты берём из ответа сервера, а не из браузера:
          // в карточке трека должны быть те же числа, что и после перезагрузки
          added.push({ ...trackFromMeta(track), segments: payload.segments })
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
      refreshBadges()
    }

    return { added, failed }
  }

  async function removeTrack(id) {
    errorMessage.value = ''

    try {
      await deleteTrack(id)
    } catch (error) {
      errorMessage.value = toMessage(error, 'Не удалось удалить трек')

      return false
    }

    tracks.value = tracks.value.filter((track) => track.id !== id)

    // Удалили показанный трек — снимаем выбор, карта очищается
    if (selectedId.value === id) {
      selectedId.value = null
    }

    refreshBadges()

    return true
  }

  // Новое название трека: сервер сохранил его первым, поэтому в списке меняем только имя —
  // точки, метрики и выбранный трек остаются на месте
  async function renameTrack(id, name) {
    errorMessage.value = ''

    let meta
    try {
      meta = await renameTrackRequest(id, name)
    } catch (error) {
      errorMessage.value = toMessage(error, 'Не удалось переименовать трек')

      return false
    }

    tracks.value = tracks.value.map((track) =>
      track.id === id ? { ...track, name: meta?.name ?? name } : track
    )

    return true
  }

  // Скачивание трека из списка: у своего адрес идёт по сессии, у чужого — открытый
  // адрес владельца (выбирает downloadTrackGpx), файл сохраняет браузер. Список и карта
  // не меняются — показываем только ошибку, если трек не отдался
  async function downloadTrack(track) {
    errorMessage.value = ''

    try {
      await downloadTrackGpx(track)
    } catch (error) {
      errorMessage.value = toMessage(error, 'Не удалось скачать трек')
    }
  }

  function selectTrack(id) {
    selectedId.value = tracks.value.some((track) => track.id === id) ? id : null
  }

  // Правка трека в редакторе: сервер пересобрал GPX и пересчитал метрики,
  // поэтому в списке меняем и метаданные, и точки для карты. Список заново
  // не грузим: порядок треков и открытый трек должны остаться на месте
  function applyTrackEdit(id, meta, segments) {
    if (!id || !meta) return false

    let found = false

    tracks.value = tracks.value.map((track) => {
      if (track.id !== id) return track

      found = true

      return {
        ...track,
        ...trackFromMeta(meta),
        // Точки могли не прийти (например, сохранили только обложку) — тогда
        // оставляем линию, которая уже есть в списке
        segments: Array.isArray(segments) ? segments : track.segments
      }
    })

    if (found) refreshBadges()

    return found
  }

  // Несколько новых треков за раз (например, части после разделения): порядок
  // переданных записей сохраняем, первым открываем первый трек. Достижения
  // пересчитываем один раз, а не после каждого добавления
  function addTracks(entries) {
    const added = (entries ?? [])
      .filter((entry) => entry?.meta?.id)
      .map(({ meta, segments }) => ({
        ...trackFromMeta(meta),
        segments: Array.isArray(segments) ? segments : []
      }))

    if (!added.length) return []

    const addedIds = new Set(added.map((track) => track.id))

    tracks.value = [...added, ...tracks.value.filter((item) => !addedIds.has(item.id))]
    selectedId.value = added[0].id
    refreshBadges()

    return added
  }

  // Трек, нарисованный вручную в редакторе: сервер уже посчитал метрики и вернул
  // метаданные, поэтому кладём трек первым в список и сразу открываем его — так же,
  // как после загрузки GPX
  function addTrack(meta, segments) {
    const [track] = addTracks([{ meta, segments }])

    return track ?? null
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
              gpx: buildGpx(legacy)
            }
          })

          moved.push({
            ...trackFromMeta(track),
            // В localStorage точки хранились все — на карту отдаём прореженные,
            // как и у треков, загруженных с сервера
            segments: decimateSegments(legacy.segments, pointStep)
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
      refreshBadges()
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
    renameTrack,
    downloadTrack,
    selectTrack,
    applyTrackEdit,
    addTrack,
    addTracks,
    migrateLegacyTracks
  }
}
