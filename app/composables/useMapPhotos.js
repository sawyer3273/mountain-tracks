// Фото на карте: показывать маркеры снимков или скрыть их. Состояние общее
// (useState): переключатель стоит на самой карте, но выбор должен пережить
// переход в 3D-обзор и обратно. Запоминается в localStorage.
const PHOTOS_VISIBLE_STORAGE_KEY = 'mountain-tracks.map-photos'

export function useMapPhotos() {
  // По умолчанию фото показаны: по ним видно, где сделаны снимки
  const photosVisible = useState('map:photos-visible', () => true)

  // Сохранённый выбор читаем только на клиенте: localStorage недоступен на сервере
  function readStoredPhotoVisibility() {
    try {
      const saved = window.localStorage.getItem(PHOTOS_VISIBLE_STORAGE_KEY)

      if (saved === 'shown') photosVisible.value = true
      else if (saved === 'hidden') photosVisible.value = false
    } catch {
      // Приватный режим или отключённое хранилище — остаёмся на значении по умолчанию
    }
  }

  function setPhotosVisible(next) {
    const value = Boolean(next)

    if (photosVisible.value === value) return

    photosVisible.value = value

    try {
      window.localStorage.setItem(PHOTOS_VISIBLE_STORAGE_KEY, value ? 'shown' : 'hidden')
    } catch {
      // Не критично: переключатель работает, просто выбор не запомнится
    }
  }

  function togglePhotos() {
    setPhotosVisible(!photosVisible.value)
  }

  return { photosVisible, setPhotosVisible, togglePhotos, readStoredPhotoVisibility }
}
