import { isMapView, VIEW_HEAT, VIEW_TRACKS } from '~/utils/mapViews'

// Вид обычной карты: линии треков или тепловая карта. Состояние общее для всех
// компонентов (useState): переключатель стоит на самой карте, но выбор вида должен
// пережить переход в 3D-обзор и обратно. Запоминается в localStorage.
const VIEW_MODE_STORAGE_KEY = 'mountain-tracks.view-mode'

export function useMapViewMode() {
  // По умолчанию открываем тепловую карту: по ней сразу видно, где хожено чаще
  const viewMode = useState('map:view-mode', () => VIEW_HEAT)

  const isHeatMode = computed(() => viewMode.value === VIEW_HEAT)

  // Сохранённый вид читаем только на клиенте: localStorage недоступен на сервере
  function readStoredViewMode() {
    try {
      const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY)

      if (isMapView(saved)) viewMode.value = saved
    } catch {
      // Приватный режим или отключённое хранилище — остаёмся на виде по умолчанию
    }
  }

  // Выбор вида. «3D все треки» сюда не попадает — это режим страницы, см. pages/index.vue
  function setViewMode(next) {
    if (!isMapView(next) || viewMode.value === next) return

    viewMode.value = next

    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, next)
    } catch {
      // Не критично: переключатель работает, просто выбор не запомнится
    }
  }

  return { viewMode, isHeatMode, setViewMode, readStoredViewMode, VIEW_TRACKS, VIEW_HEAT }
}
