// Географические метки на карте — вершины рядом с треком: показывать их или
// скрыть. Устроено так же, как у фото (useMapPhotos.js): состояние общее
// (useState), поэтому выбор действует сразу на карте трека, на /map и в 3D-видах,
// и запоминается в localStorage.
const SUMMITS_VISIBLE_STORAGE_KEY = 'mountain-tracks.map-summits'

export function useMapSummits() {
  // По умолчанию вершины показаны: они поясняют, что за горы вокруг трека
  const summitsVisible = useState('map:summits-visible', () => true)

  // Сохранённый выбор читаем только на клиенте: localStorage недоступен на сервере
  function readStoredSummitVisibility() {
    try {
      const saved = window.localStorage.getItem(SUMMITS_VISIBLE_STORAGE_KEY)

      if (saved === 'shown') summitsVisible.value = true
      else if (saved === 'hidden') summitsVisible.value = false
    } catch {
      // Приватный режим или отключённое хранилище — остаёмся на значении по умолчанию
    }
  }

  function setSummitsVisible(next) {
    const value = Boolean(next)

    if (summitsVisible.value === value) return

    summitsVisible.value = value

    try {
      window.localStorage.setItem(SUMMITS_VISIBLE_STORAGE_KEY, value ? 'shown' : 'hidden')
    } catch {
      // Не критично: переключатель работает, просто выбор не запомнится
    }
  }

  function toggleSummits() {
    setSummitsVisible(!summitsVisible.value)
  }

  return { summitsVisible, setSummitsVisible, toggleSummits, readStoredSummitVisibility }
}
