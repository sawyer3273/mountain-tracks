// Хранилище загруженных треков: список + сохранение в localStorage.
// Состояние общее для всех компонентов (useState), поэтому список, карта и статистика
// всегда показывают одни и те же данные.
const STORAGE_KEY = 'mountain-tracks.tracks'
// 6 знаков после запятой — примерно 11 см, для трека этого достаточно,
// зато JSON в localStorage заметно короче
const COORDINATE_PRECISION = 1e6
const ELEVATION_PRECISION = 10

function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  return `track-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function round(value, factor) {
  return Math.round(value * factor) / factor
}

// Округляем координаты, чтобы трек с тысячами точек не раздувал localStorage
function normalizeSegments(segments) {
  return segments
    .map((segment) =>
      segment
        .map(([lon, lat, ele]) => {
          if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null

          const point = [round(lon, COORDINATE_PRECISION), round(lat, COORDINATE_PRECISION)]
          if (Number.isFinite(ele)) point.push(round(ele, ELEVATION_PRECISION))

          return point
        })
        .filter(Boolean)
    )
    .filter((segment) => segment.length > 1)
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

export function useTracks() {
  // Новые треки идут первыми, чтобы свежий трек был виден без прокрутки списка
  const tracks = useState('tracks:list', () => [])
  const selectedId = useState('tracks:selected-id', () => null)
  const storageError = useState('tracks:storage-error', () => '')
  const isRestored = useState('tracks:restored', () => false)

  const selectedTrack = computed(
    () => tracks.value.find((track) => track.id === selectedId.value) ?? null
  )

  function readFromStorage() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (!raw) return

      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        tracks.value = parsed.filter(isStoredTrack)
      }
    } catch {
      storageError.value = 'Не удалось прочитать сохранённые треки из localStorage'
    }
  }

  function persist() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tracks.value))
      storageError.value = ''
    } catch {
      // Трек остаётся в памяти на эту сессию, но в localStorage не помещается
      storageError.value = 'Не удалось сохранить треки: превышен лимит localStorage'
    }
  }

  // Добавляем пачку треков: список и localStorage обновляем один раз,
  // иначе при загрузке нескольких файлов JSON сериализовался бы на каждый файл
  function addTracks(payloads) {
    const added = []

    for (const payload of payloads ?? []) {
      const normalized = normalizeSegments(payload?.segments ?? [])
      if (!normalized.length) continue

      added.push({
        id: createId(),
        name: payload.name || 'Без названия',
        distanceKm: payload.distanceKm,
        ascentM: payload.ascentM,
        segments: normalized
      })
    }

    if (!added.length) return []

    // Новые треки идут первыми, чтобы свежий трек был виден без прокрутки списка;
    // внутри пачки порядок файлов сохраняем, поэтому первый файл оказывается сверху
    tracks.value = [...added, ...tracks.value]
    // Показываем первый из только что загруженных треков
    selectedId.value = added[0].id
    persist()

    return added
  }

  function addTrack(payload) {
    return addTracks([payload])[0] ?? null
  }

  function removeTrack(id) {
    tracks.value = tracks.value.filter((track) => track.id !== id)

    // Удалили показанный трек — снимаем выбор, карта очищается
    if (selectedId.value === id) {
      selectedId.value = null
    }

    persist()
  }

  function selectTrack(id) {
    selectedId.value = tracks.value.some((track) => track.id === id) ? id : null
  }

  // Сохранённые треки читаем один раз на клиенте (localStorage недоступен на сервере)
  if (import.meta.client && !isRestored.value) {
    onMounted(() => {
      if (isRestored.value) return

      isRestored.value = true
      readFromStorage()
    })
  }

  return {
    tracks: readonly(tracks),
    selectedId: readonly(selectedId),
    selectedTrack,
    storageError: readonly(storageError),
    addTrack,
    addTracks,
    removeTrack,
    selectTrack
  }
}
