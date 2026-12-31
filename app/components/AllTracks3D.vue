<script setup>
// Режим «все треки в 3D»: обзор всех треков сразу на MapLibre GL с рельефом.
// Стиль карты, высоты, рельеф, курсор и облёт берутся из общих модулей
// (app/utils/map3d.js и app/composables/use*.js) — тех же, что у 3D-вида одного
// трека. Здесь только своё: линии всех треков, список и карточка.
// Полные точки треков не грузятся: список приходит упрощённой геометрией
// (/api/tracks/overview), а точки выбранного трека докачиваются по требованию.
import {
  formatTrackDate,
  groupTracksByYear,
  sortTracksByDate
} from '#shared/utils/trackDate'
import {
  ALL_TRACKS_MIN_ZOOM,
  bboxFromMaplibreBounds,
  trackLabelText
} from '#shared/utils/trackView'
import { applyTrackListFilters } from '#shared/utils/trackDifficulty'
import { mapTrackWidthScale } from '#shared/utils/mapTrackStyle'
import { summitLonLatPoints } from '#shared/utils/summits'
import {
  COMMENT_POINT_SNAP_M,
  COMMENT_TARGET_POINT,
  commentPointKey,
  nearestCommentPoint,
  nearestTrackPoint
} from '#shared/utils/comments'
import { KCAL_HINT, useTrackKcal } from '~/composables/useTrackKcal'
import { useAllTracksMode } from '~/composables/useAllTracksMode'
import { useMapHandoff } from '~/composables/useMapHandoff'
import { useTrackListFilters } from '~/composables/useTrackListFilters'
import { useTrackUpload } from '~/composables/useTrackUpload'
import { useTracksInView } from '~/composables/useTracksInView'
import {
  downloadTrackGpx,
  fetchTrackOverview,
  fetchTrackOwner,
  fetchTrackSegments,
  isUnauthorized,
  renameTrack,
  toMessage
} from '~/utils/trackApi'
import {
  FLIGHT_PITCH,
  OVERVIEW_PADDING,
  OVERVIEW_PITCH,
  START_PITCH,
  addFlightCursorImage,
  elevationTilesUrl,
  map3dStyle,
  trackBounds,
  unionBounds
} from '~/utils/map3d'
import { VIEW_3D_TRACKS } from '~/utils/mapViews'
import { photoNeighbours, photoSequence } from '~/utils/photoSequence'

const emit = defineEmits(['show-map'])

// Убираем из адреса открытый трек и владельца, оставляя режим 3D (?mode=3d)
function clearTrackQuery() {
  if (!route.query.user && !route.query.track) return

  const query = { ...route.query }

  delete query.user
  delete query.track
  router.replace({ query })
}

// Возврат к своим трекам прямо из 3D. Адрес мог указывать на чужого пользователя
// (?user=<id>) — его убираем, иначе карта снова откроет его треки по ссылке.
// Вместе с владельцем убираем и открытый у него трек: ссылка ?track=<id> без user=
// теперь разрешается по серверу (см. applyRouteOwner), и чужой трек открылся бы снова
function showOwnTracks() {
  clearActiveUser()
  clearTrackQuery()
}

// Переключатель видов над картой: «Треки» и «Heatmap» — это возврат на обычную карту
// с выбранным видом, третий пункт (3D) — текущий режим, на него не реагируем
function onViewModeChange(next) {
  if (next === VIEW_3D_TRACKS) return

  emit('show-map', next)
}

const config = useRuntimeConfig()
const route = useRoute()
const router = useRouter()
// Адрес страницы: сам режим (?mode=3d) и открытый трек (?mode=3d&track=<id>).
// Клик по треку — в списке или по линии на карте — пишет его сюда, поэтому ссылкой
// можно поделиться: она откроет 3D-обзор с выделенным треком
const ROUTE_TRACK_KEY = 'track'
// Владелец открытого трека в адресе (?user=<id>): чужие треки открываются той же
// парой параметров, что и на обычной карте — /map?mode=3d&user=<id>&track=<id>
const ROUTE_USER_KEY = 'user'
const MODE_QUERY_KEY = 'mode'
const MODE_QUERY_3D = '3d'

// Значение параметра из адреса страницы; пустая строка — параметра нет
function routeParam(key) {
  const value = route.query[key]
  const id = Array.isArray(value) ? value[0] : value

  return typeof id === 'string' ? id.trim() : ''
}

// Адрес плиток высот — тот же, что у 3D-вида одного трека
const ELEVATION_URL = elevationTilesUrl(config.public.elevationTilesUrl)

const SOURCE_ID = 'all-tracks'
const GLOW_LAYER_ID = 'all-tracks-glow'
const CASING_LAYER_ID = 'all-tracks-casing'
const LINE_LAYER_ID = 'all-tracks-line'
const LINE_LAYERS = [GLOW_LAYER_ID, CASING_LAYER_ID, LINE_LAYER_ID]
// Ширины и прозрачность: треки должны читаться и на общем плане, когда камера
// далеко от них. Поэтому линии широкие и почти непрозрачные, светлый ободок
// отделяет их от пёстрого рельефа, а мягкое свечение цветом трека добавляет
// контраста на светлых склонах. Выбранный трек толще и ярче.
// Числа даны для ширины 4 px — остальные значения ширины из профиля их масштабируют
const GLOW_WIDTH = 16
const GLOW_WIDTH_ACTIVE = 24
const GLOW_OPACITY = 0.22
const GLOW_OPACITY_ACTIVE = 0.4
const CASING_WIDTH = 7
const CASING_WIDTH_ACTIVE = 11
const LINE_WIDTH = 5
const LINE_WIDTH_ACTIVE = 7.5
const LINE_OPACITY = 0.95
const CASING_OPACITY = 0.9
// Подписи названий в 3D — только на близком масштабе, иначе они наезжают друг на друга
const LABELS_MIN_ZOOM = 10
// Дальше этого приближаться к одному треку не нужно: линия и так во весь экран
const MAX_TRACK_ZOOM = 15

const containerEl = ref(null)
// Список треков грузится с сервера, 3D-карта поднимается следом
const isLoading = ref(true)
const loadError = ref('')
const authRequired = ref(false)
const mapError = ref('')
const isMapReady = ref(false)
const tracks = ref([])
const selectedId = ref(null)
const search = ref('')
// Фильтры списка: те же чипы сложности и сортировка, что на обычной карте;
// хранятся в адресе страницы, поэтому переживают переключение 2D/3D
const {
  levels: difficultyFilter,
  sort: listSort,
  filters: listFilters
} = useTrackListFilters()

// Комментарии к точкам выбранного трека: сводка, маркеры и открытая панель
const { summaries: commentSummaries, summaryOf, loadSummary } = useTrackComments()
const commentPanel = ref(null)
const commentPanelKey = computed(() => {
  const target = commentPanel.value
  if (!target) return ''

  return `${target.trackId}:${target.targetType}:${target.pointKey ?? ''}`
})
let lineCommentPopup = null
const pointCommentMarkers = new Map()

// Режим «Все треки»: публичные треки всех пользователей в видимой области 3D-карты.
// Запросы по bbox с LOD, кэшем и отменой устаревших ответов — общий композабл с 2D
const { allTracksMode: isAllTracksMode, setAllTracksMode } = useAllTracksMode()
// Место, на котором пользователь смотрел обычную карту: без своих треков обзор
// открывается там же, а не на общем виде, и сразу наклонным
const { mapHandoff } = useMapHandoff()
const {
  tracks: viewTracks,
  photos: viewPhotos,
  total: viewTotal,
  truncated: viewTruncated,
  isLoading: isViewLoading,
  errorMessage: viewError,
  zoomTooLow: isViewZoomTooLow,
  minZoom: viewMinZoom,
  activate: activateView,
  deactivate: deactivateView,
  schedule: scheduleView,
  retry: retryView
} = useTracksInView()
// На мобильных список — нижняя шторка над общей строкой кнопок «Треки» и
// «Пользователи»: по умолчанию она закрыта, карта и карточка важнее. Состояние общее
// с блоком пользователей и обычной картой (composables/useMapMobileSheet.js)
const { openSheet, closeMobileSheet, toggleMobileSheet } = useMapMobileSheet()
const isPanelOpen = computed(() => openSheet.value === 'tracks')

function togglePanel() {
  toggleMobileSheet('tracks')
}
// Полный экран: 3D-обзор растягивается на всё окно, а список треков убирается —
// карта занимает всё место. Выход — кнопка на самой карте или Escape
const isFullscreen = ref(false)
// Кнопки входа и выхода из полного экрана: на них переводим фокус при переключении,
// иначе после исчезновения нажатой кнопки фокус падает на начало страницы
const fsOpenEl = ref(null)
const fsExitEl = ref(null)
// Ширина та же, что у медиазапроса ниже: на телефоне выбор трека убирает список
// в кнопку-строку, как это делает сам тоггл списка
const NARROW_LAYOUT_QUERY = '(max-width: 860px)'

function isNarrowLayout() {
  return typeof window !== 'undefined' && window.matchMedia(NARROW_LAYOUT_QUERY).matches
}
const isLoadingGeometry = ref(false)
// Пролёт уже готовится: точки трека докачиваются, повторное нажатие игнорируем
const isPreparingFlight = ref(false)
// id трека, у которого сейчас сохраняется новое название: его поле ввода заблокировано
const renamingId = ref(null)
// Загрузка GPX прямо из 3D-обзора: кнопка та же, что на обычной карте, логика общая
// (composables/useTrackUpload.js). Здесь — только поле выбора файлов и обновление
// обзора после сохранения
const uploadInputEl = ref(null)
const {
  isParsing,
  isUploading,
  drafts: uploadDrafts,
  error: uploadError,
  uploadButtonLabel,
  openFileDialog,
  onFileChange,
  onDraftRename,
  onDraftDate,
  saveDrafts,
  cancelDrafts
} = useTrackUpload()

// 3D показывает те же треки, что и обычная карта: если в блоке справа выбран
// другой пользователь, рисуем его треки вместо своих. Тот же выбор действует
// и для точек, которые докачиваются под пролёт. currentUserId нужен, чтобы
// отличить гостя: своих треков у него нет, и «Мои треки» ему нечего возвращать
const {
  activeUserId,
  activeUser,
  isOtherUserActive,
  clearActiveUser,
  suspendActiveUser,
  takeRememberedUserId,
  currentUserId,
  loadUsers,
  showUserTracks
} = useUsers()
const viewedUserId = computed(() => (isOtherUserActive.value ? activeUserId.value : null))
const viewedUser = computed(() => (isOtherUserActive.value ? activeUser.value : null))

// Рельеф не загрузился: сообщение и плоская карта с треками
const {
  reliefError,
  startTimer: startReliefTimer,
  attach: attachRelief
} = useMap3dRelief({ elevationUrl: ELEVATION_URL, onFail: onReliefFail })

// Облёт выбранного трека: камера, курс и курсор-шарик — общий композабл
const {
  isFlying,
  stop: stopFlightAnim,
  toggle: toggleFlightAnim
} = useTrack3dFlight({
  getMap: () => map,
  getPoints: () => selectedPoints(),
  getPitch: () => (reliefError.value ? 0 : FLIGHT_PITCH)
})

let maplibregl = null
let map = null
let detachRelief = null
let hoverPopup = null
let viewPrepared = false
let isUnmounted = false
// Полная геометрия выбранных треков: id → сегменты. Тянем только по требованию
const fullGeometry = new Map()
// Запросы в полёте: выбор трека и кнопка «Пролёт» не должны качать одно и то же дважды
const geometryRequests = new Map()
// Подписи треков на карте: id → { marker, element }
const labels = new Map()
// Подписи вершин: ключ вершины → { marker }. Ключ — сама вершина, а не трек:
// одна гора может быть у нескольких треков, а точка на карте нужна одна
const summitLabels = new Map()

// Треки в порядке «новые сверху»: тот же порядок, что и в списке на обычной карте
const sortedTracks = computed(() => sortTracksByDate(tracks.value))

const selectedTrack = computed(
  () => tracks.value.find((track) => track.id === selectedId.value) ?? null
)

// Карточка трека поверх карты. Трек, выбранный строкой списка, карточку не открывает:
// на узком экране она закрывала бы собой карту, а выделенная линия, подпись и строка
// списка и так показывают, какой трек открыт. По клику на самой карте (линия или
// подпись) карточка возвращается: id трека, для которого её скрыли выбором из списка
const cardDismissedId = ref(null)
const cardTrack = computed(() =>
  selectedTrack.value?.id === cardDismissedId.value ? null : selectedTrack.value
)

// Страница трека живёт по slug; трек без slug открываем по id — сервер сам
// приведёт адрес к текущему slug
function trackPageLink(track) {
  const slug = String(track?.slug ?? '').trim()

  return `/track/${encodeURIComponent(slug || track?.id || '')}`
}

// Один источник и один FeatureCollection: линии всех треков рисуются тремя слоями.
// И в «Треках», и в обзоре всех треков цвета из настроек профиля: выбранный трек
// (один — открытый в списке или ссылкой) цветом выбранного, все остальные —
// цветом «остальных треков»
const trackFeatures = computed(() => ({
  type: 'FeatureCollection',
  features: sortedTracks.value.map((track) => {
    const color = track.id === selectedId.value
      ? profileMapStyle.value.selectedColor
      : profileMapStyle.value.otherColor

    return {
      type: 'Feature',
      properties: { id: track.id, color },
      geometry: track.lines.length > 1
        ? { type: 'MultiLineString', coordinates: track.lines }
        : { type: 'LineString', coordinates: track.lines[0] }
    }
  })
}))

// Список под картой: поиск по названию виден всегда — короткий список он не портит,
// а искать название проще полем, чем глазами
const searchedTracks = computed(() => {
  const query = search.value.trim().toLowerCase()

  if (!query) return sortedTracks.value

  return sortedTracks.value.filter(
    (track) =>
      track.name.toLowerCase().includes(query) ||
      String(track.ownerName ?? '').toLowerCase().includes(query)
  )
})

const visibleTracks = computed(() =>
  applyTrackListFilters(searchedTracks.value, listFilters.value)
)

// Список сбоку от карты: тот же блок, что и на обычной карте (components/TrackList.vue),
// с той же группировкой по годам — в 3D список выглядит так же. При сортировке
// по сложности годы перемешиваются, поэтому список идёт без заголовков
const trackGroups = computed(() => {
  if (listSort.value !== 'date') {
    return visibleTracks.value.length
      ? [{ key: 'difficulty', year: null, tracks: visibleTracks.value }]
      : []
  }

  return groupTracksByYear(visibleTracks.value)
})

// Заголовки годов нужны, только когда групп больше одной и список по дате
const showGroupTitles = computed(
  () => listSort.value === 'date' && trackGroups.value.length > 1
)

// «✎» правки названия есть только у своих треков: чужие не трогаем,
// как и на обычной карте
const canEditTracks = computed(() => !viewedUser.value && !isAllTracksMode.value)

// Заголовок панели: у чужих треков сразу видно, чьи они
const panelTitle = computed(() => {
  if (isAllTracksMode.value) return 'Все треки в видимой области'

  const name = viewedUser.value?.name || viewedUser.value?.username

  return name ? `Треки пользователя ${name}` : 'Загруженные треки'
})

// Поиск не нашёл ничего: подсказка вместо пустого списка
const emptyListText = computed(() => {
  if (
    difficultyFilter.value.length &&
    !search.value.trim() &&
    searchedTracks.value.length &&
    !visibleTracks.value.length
  ) {
    return 'Нет треков с выбранной сложностью'
  }

  if (isAllTracksMode.value) {
    if (isViewZoomTooLow.value) return 'Приблизьте карту, чтобы увидеть треки всех пользователей'
    if (isViewLoading.value) return 'Загружаем треки…'
    if (viewError.value) return ''

    return 'В видимой области треков нет'
  }

  return tracks.value.length ? 'Ничего не найдено' : ''
})

// Загрузка и ошибка обзора: в обычном режиме — свои, в режиме всех треков — bbox-запроса
const isLoadingNow = computed(() => (isAllTracksMode.value ? isViewLoading.value : isLoading.value))
const loadErrorNow = computed(() => (isAllTracksMode.value ? viewError.value : loadError.value))

const metersFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const kilometersFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
})

function formatDistance(distanceKm) {
  return `${kilometersFormat.format(distanceKm)} км`
}

function formatAscent(ascentM) {
  return `${metersFormat.format(ascentM)} м`
}

function formatDate(track) {
  return track ? formatTrackDate(track) : ''
}

// Калории — общая оценка по метрикам трека и весу из профиля
const { formatKcal } = useTrackKcal()

// Вес из профиля: без него калории не считаются, и об этом говорит подсказка под списком.
// Цвета и ширина линий — тоже из профиля (настройки карты)
const { weightKg, mapStyle: profileMapStyle } = useProfile()

const selectedKcal = computed(() => formatKcal(selectedTrack.value))

// Подсказки над картой. Ошибки (карта, рельеф, загрузка треков) показываем всегда,
// а мягкие подсказки — «загружаем», «смотреть можно без входа» — только вне полного
// экрана: в полном экране остаётся одна карта, и блоку поверх неё места нет
const hintsError = computed(
  () => Boolean(mapError.value || reliefError.value || loadErrorNow.value)
)
const hintsSoft = computed(
  () => Boolean(isLoadingNow.value || authRequired.value || (!isMapReady.value && !mapError.value))
)
const hintsVisible = computed(
  () =>
    hintsError.value ||
    (hintsSoft.value && !isFullscreen.value) ||
    (isAllTracksMode.value && !isFullscreen.value)
)

// Полная геометрия трека: грузим один раз и запоминаем. Пустой массив — попытка
// уже была, второй раз сеть не дёргаем. Параллельные вызовы ждут один запрос
async function ensureGeometry(trackId) {
  if (fullGeometry.has(trackId)) return fullGeometry.get(trackId)

  const pending = geometryRequests.get(trackId)

  if (pending) return pending

  isLoadingGeometry.value = true

  const request = (async () => {
    try {
      const track = tracks.value.find((item) => item.id === trackId)
      // В своём обзоре чужие треки участия несут ownerId, у своих его нет; в
      // чужом обзоре владелец — viewedUserId, а в обзоре всех треков — сам трек
      const ownerId = track?.ownerId || viewedUserId.value || null
      const segments = await fetchTrackSegments(trackId, ownerId)

      fullGeometry.set(trackId, segments)

      return segments
    } catch {
      fullGeometry.set(trackId, [])

      return []
    } finally {
      geometryRequests.delete(trackId)
      isLoadingGeometry.value = false
    }
  })()

  geometryRequests.set(trackId, request)

  return request
}

// Точки выбранного трека для облёта: линия без высоты, MapLibre кладёт её на рельеф
function selectedPoints() {
  const segments = fullGeometry.get(selectedId.value) ?? []

  return segments.filter((segment) => segment.length > 1).map((segment) => segment.map(([lon, lat]) => [lon, lat])).flat()
}

// Ширины линий с учётом настройки ширины из профиля: базовые числа заданы для
// ширины 4 px, поэтому умножаем их на масштаб
function scaledLineWidths() {
  const scale = mapTrackWidthScale(profileMapStyle.value.width)

  return {
    glow: GLOW_WIDTH * scale,
    glowActive: GLOW_WIDTH_ACTIVE * scale,
    casing: CASING_WIDTH * scale,
    casingActive: CASING_WIDTH_ACTIVE * scale,
    line: LINE_WIDTH * scale,
    lineActive: LINE_WIDTH_ACTIVE * scale
  }
}

// Выделение: выбранный трек толще и ярче, остальные полупрозрачные
function applySelection() {
  if (!map?.getLayer(LINE_LAYER_ID)) return

  // Цвет выбранного трека хранится в свойствах фич — обновляем данные источника
  map.getSource(SOURCE_ID)?.setData(trackFeatures.value)
  const widths = scaledLineWidths()
  const isSelected = ['==', ['get', 'id'], selectedId.value ?? '']

  map.setPaintProperty(GLOW_LAYER_ID, 'line-width', ['case', isSelected, widths.glowActive, widths.glow])
  map.setPaintProperty(GLOW_LAYER_ID, 'line-opacity', ['case', isSelected, GLOW_OPACITY_ACTIVE, GLOW_OPACITY])
  map.setPaintProperty(CASING_LAYER_ID, 'line-width', ['case', isSelected, widths.casingActive, widths.casing])
  map.setPaintProperty(CASING_LAYER_ID, 'line-opacity', ['case', isSelected, 1, CASING_OPACITY])
  map.setPaintProperty(LINE_LAYER_ID, 'line-width', ['case', isSelected, widths.lineActive, widths.line])
  map.setPaintProperty(LINE_LAYER_ID, 'line-opacity', ['case', isSelected, 1, LINE_OPACITY])
  updateLabels()
}

function selectTrack(id) {
  const next = id && tracks.value.some((track) => track.id === id) ? id : null

  if (selectedId.value === next) return

  closeLineCommentPopup()
  closeCommentPanel()
  // Новое выделение (или его снятие) карточку не скрывает: её прячет только выбор
  // строки списка (см. focusTrack)
  cardDismissedId.value = null
  selectedId.value = next
  stopFlightAnim()
  applySelection()
  // Открытый трек сразу попадает в адрес: /map?mode=3d&track=<id>.
  // В обзоре всех треков адрес не привязываем к чужому треку
  if (!isAllTracksMode.value) syncRoute()

  // Полную геометрию тянем только для выбранного трека — под пролёт и комментарии
  if (next) {
    ensureGeometry(next)
    loadSummary(next)
  }
}

// Клик по треку на самой карте: линия, подпись или пустое место уже учтены вызывающим.
// Трек был выделен строкой списка (карточки нет) — этот клик её возвращает
function selectTrackFromMap(id) {
  cardDismissedId.value = null
  selectTrack(id)
}

// Снятие выделения: клик по пустому месту карты
function clearSelection() {
  if (!selectedId.value) return

  selectTrack(null)
}

// Охват одного трека с вершинами рядом: bbox линии и точки вершин. Вершина стоит
// в стороне от линии, и без неё подпись вершины осталась бы за краем кадра
function trackFitBounds(track) {
  const bbox = track?.bbox ?? null
  const summits = summitLonLatPoints(track?.summits)
  if (!summits.length) return bbox

  return unionBounds([bbox, trackBounds(summits)])
}

// "Показать все" и первый вид: объединённый bbox всех треков и наклон камеры
function fitAll(duration = 0) {
  if (!map) return

  const bounds = unionBounds(tracks.value.map(trackFitBounds))

  if (!bounds) return

  map.fitBounds(bounds, {
    padding: OVERVIEW_PADDING,
    pitch: reliefError.value ? 0 : OVERVIEW_PITCH,
    bearing: 0,
    maxZoom: MAX_TRACK_ZOOM,
    duration
  })
}

// Клик по списку: подлетаем к треку и выделяем его. Карточка поверх карты при этом
// не открывается (showCard: false) — её показывает клик по самой линии или подписи,
// а также ссылка с ?track=<id>. На телефоне шторка списка после выбора трека
// убирается — ровно как по кнопке «Треки» в нижней строке: остаются карта и трек на ней
function focusTrack(track, { showCard = true } = {}) {
  selectTrack(track.id)

  if (!showCard) cardDismissedId.value = track.id

  if (isNarrowLayout()) closeMobileSheet('tracks')

  flyToTrack(track)
}

// Строка списка: трек выделяется и камера летит к нему, но карточка не всплывает
function onListedTrackClick(track) {
  focusTrack(track, { showCard: false })
}

// Камера к одному треку. Карты ещё нет — приблизимся, когда она поднимется
// (см. applyRouteTrack в prepareView), поэтому здесь просто ничего не делаем
function flyToTrack(track) {
  const bounds = trackFitBounds(track)
  if (!map || !bounds) return

  map.fitBounds(bounds, {
    padding: OVERVIEW_PADDING,
    pitch: reliefError.value ? 0 : START_PITCH,
    bearing: 0,
    maxZoom: MAX_TRACK_ZOOM,
    duration: 800
  })
}

// Открытый трек и сам режим — в адресе: /map?mode=3d&track=<id>. Остальные параметры
// (user, вид карты) не трогаем: по ним открывается выбранный пользователь
function syncRoute() {
  if (isAllTracksMode.value) return

  const trackId = selectedId.value ?? ''
  const query = { ...route.query }

  query[MODE_QUERY_KEY] = MODE_QUERY_3D

  if (trackId) query[ROUTE_TRACK_KEY] = trackId
  else delete query[ROUTE_TRACK_KEY]

  const sameState =
    (query[ROUTE_TRACK_KEY] ?? '') === routeParam(ROUTE_TRACK_KEY) &&
    routeParam(MODE_QUERY_KEY) === MODE_QUERY_3D

  if (sameState) return

  router.replace({ query })
}

// Открываем трек из адреса. Список треков приходит с сервера позже адреса, поэтому
// функцию зовут ещё и после загрузки, а flyToSelected нужен, когда карта поднялась
// уже после того, как трек выделился: остаётся навести на него камеру.
// Параметра нет — выделение снимаем: адрес здесь главный
function applyRouteTrack({ flyToSelected = false } = {}) {
  if (isAllTracksMode.value) return

  const trackId = routeParam(ROUTE_TRACK_KEY)

  if (!trackId) {
    if (selectedId.value) selectTrack(null)

    return
  }

  const track = tracks.value.find((item) => item.id === trackId)

  // Трек удалён, чужой или список ещё не загрузился — ничего не меняем и ждём
  if (!track) return

  if (selectedId.value === track.id) {
    if (flyToSelected) flyToTrack(track)

    return
  }

  focusTrack(track)
}

// Ссылка на трек: /map?mode=3d&track=<id> владельца не несёт, а обзор без ?user=<id>
// отдаёт только свои треки — гостю он вообще отвечает 401. Поэтому владельца берём
// из адреса или спрашиваем у сервера по самому треку и показываем его треки тем же
// путём, что и по ?user=<id>; дальше трек откроется сам (см. reloadOverview).
// Пару «трек + владелец» из адреса проверяем: ссылка могла устареть или собраться
// руками — тогда настоящего владельца спрашиваем у сервера и адрес правим
let checkedRouteLink = ''

async function applyRouteOwner() {
  if (isUnmounted || isLoading.value || isAllTracksMode.value) return

  const trackId = routeParam(ROUTE_TRACK_KEY)

  if (!trackId) return
  // Трек открыт — с адресом всё в порядке
  if (selectedId.value === trackId) return

  const addressOwnerId = routeParam(ROUTE_USER_KEY) ?? ''
  // Свой же id в адресе для 3D — то же, что «свои треки»
  const ownAddressOwner = Boolean(addressOwnerId) && addressOwnerId === currentUserId.value
  // Чьи треки показаны сейчас: с ними и сверяем трек из адреса
  const shownOwnerId = viewedUserId.value ?? ''
  const linkKey = `${trackId}|${addressOwnerId}|${shownOwnerId}`

  // Эту пару уже проверяли: удалённый трек и битую ссылку второй раз не спрашиваем
  if (checkedRouteLink === linkKey) return
  checkedRouteLink = linkKey

  // Владелец из адреса ещё не показан — сначала показываем его треки: верная ссылка
  // обойдётся без запроса к серверу, а если трека у него нет, проверим пару ниже
  if (addressOwnerId && !ownAddressOwner && addressOwnerId !== shownOwnerId) {
    showUserTracks({ id: addressOwnerId })

    return
  }

  // Трека нет среди показанных — спрашиваем владельца у сервера
  const owner = await fetchTrackOwner(trackId)

  if (isUnmounted || !owner?.id) return
  // Трек у того, чьи треки показаны: значит, его просто нет в списке (удалён)
  if (owner.id === shownOwnerId) return

  // Трек свой: владелец в адресе лишний, а показывали чужого — возвращаемся к своим
  if (owner.id === currentUserId.value) {
    if (addressOwnerId) {
      const query = { ...route.query }

      delete query[ROUTE_USER_KEY]
      router.replace({ query })
    }

    if (shownOwnerId) clearActiveUser()

    return
  }

  // Чужой трек: владельца дописываем в адрес — та же пара ?user=<id>&track=<id>
  // понимается на обычной карте, и ссылка открывается после перезагрузки без запроса
  if (owner.id !== addressOwnerId) {
    router.replace({ query: { ...route.query, [ROUTE_USER_KEY]: owner.id } })
  }

  // Треки владельца придут сами: watcher viewedUserId перезапросит обзор, а трек
  // из адреса выделится в reloadOverview. Ждать загрузку не нужно — карта должна
  // подняться сразу, поэтому вызов не ждём
  if (owner.id !== shownOwnerId) showUserTracks(owner)
}

// Подписи названий — обычные DOM-маркеры: шрифты MapLibre (glyphs) для этого не нужны,
// а zoom проверяем сами: на мелком масштабе подписи наезжают друг на друга
function labelAnchor(track) {
  const line = track.lines.reduce(
    (best, item) => (item.length > (best?.length ?? 0) ? item : best),
    null
  )

  return line ? line[Math.floor(line.length / 2)] : null
}

function updateLabels() {
  if (!map) return

  const zoomVisible = map.getZoom() >= LABELS_MIN_ZOOM

  for (const [id, { element }] of labels) {
    const active = id === selectedId.value

    // Активный трек подписан всегда, как и на обычной карте: его название важнее
    // остальных, даже когда остальные подписи на мелком масштабе скрыты
    element.style.display = zoomVisible || active ? '' : 'none'
    element.classList.toggle('all-tracks-3d__label--active', active)
  }
}

function destroyLabels() {
  for (const { marker } of labels.values()) marker.remove()

  labels.clear()
  destroySummitLabels()
}

// Ключ вершины: одна и та же гора у разных треков должна дать одну точку
function summitLabelKey(summit) {
  return `${summit.name}|${Number(summit.lat).toFixed(5)}|${Number(summit.lon).toFixed(5)}`
}

function destroySummitLabels() {
  for (const { marker } of summitLabels.values()) marker.remove()

  summitLabels.clear()
}

// Вершины рядом с треками: коралловая точка и постоянная подпись с названием.
// Подпись меньше названия трека и от масштаба не зависит — вершин мало, а имя
// нужно видеть сразу (стили — ниже, .all-tracks-3d__summit*)
function createSummitLabels() {
  if (!map) return

  destroySummitLabels()

  // Вершины скрыли свитчером — меток нет
  if (!summitsVisible.value) return

  const seen = new Set()

  for (const track of sortedTracks.value) {
    for (const summit of Array.isArray(track.summits) ? track.summits : []) {
      const lat = Number(summit?.lat)
      const lon = Number(summit?.lon)
      if (!summit?.name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue

      const key = summitLabelKey(summit)
      if (seen.has(key)) continue

      seen.add(key)

      const element = document.createElement('div')
      element.className = 'all-tracks-3d__summit'

      const label = document.createElement('span')
      label.className = 'all-tracks-3d__summit-label'
      // Название приходит из OSM: в DOM попадает только текстом
      label.textContent = summit.name

      const dot = document.createElement('span')
      dot.className = 'all-tracks-3d__summit-dot'

      element.append(label, dot)

      const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
        .setLngLat([lon, lat])
        .addTo(map)

      summitLabels.set(key, { marker })
    }
  }
}

function createLabels() {
  if (!map) return

  destroyLabels()

  // В обзоре всех треков подписи ставятся так же: названия видимых треков
  // помогают понять, чьи линии на плане, а zoom их прячет (см. updateLabels)
  for (const track of sortedTracks.value) {
    const anchor = labelAnchor(track)

    if (!anchor) continue

    const element = document.createElement('button')

    element.type = 'button'
    element.className = 'all-tracks-3d__label'
    // Название приходит от пользователя: только текст, никакой разметки.
    // В обзоре всех треков после названия в скобках стоит автор
    element.textContent = trackLabelText(track, { withOwner: isAllTracksMode.value })
    // Клик по названию выделяет трек — как клик по самой линии на карте.
    // stopPropagation: иначе клик дойдёт до карты и снимет выделение
    element.addEventListener('click', (event) => {
      event.stopPropagation()
      selectTrackFromMap(track.id)
    })

    const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
      .setLngLat(anchor)
      .addTo(map)

    labels.set(track.id, { marker, element })
  }

  // Вершины видимых треков — рядом с названиями, поверх линий
  createSummitLabels()
  updateLabels()
}

// --- Фото в 3D -------------------------------------------------------------
// В обычном режиме фото показываем у всех треков того, чьи треки открыты —
// своих или выбранного в блоке справа пользователя: видно, где сделаны снимки по
// всем походам. В обзоре всех треков фото приходят вместе с треками видимой
// области (bbox) — снимки всех авторов, без групп. Свитчер фото
// (components/PhotoVisibilitySwitch.vue) скрывает их целиком. Снимки из групп не
// дублируем: у группы своя метка «Группа: N фото».
// Превью подгружаются лениво: в маркер и попап попадает превью 400 px, а по клику
// снимок открывается на весь экран — там уже большая версия (до 1600 px)

// id → marker: фото пользователя и метки групп
const photoMarkers = new Map()
const photoGroupMarkers = new Map()
let photoPopup = null
let photoMarkersSignature = ''
// Приближение карты, когда переходим к соседнему снимку стрелкой в превью
const PHOTO_ZOOM = 14

// Фото того, чьи треки открыты: свои или другого пользователя — данные те же, что
// на странице «Фото» и на обычной карте
const { activeGroups, placedActivePhotos, loadPhotos, photosOfActiveGroup } = usePhotos()

// Показывать ли фото на карте: выбор общий с обычной картой и запоминается
const { photosVisible, readStoredPhotoVisibility } = useMapPhotos()
// Показывать ли вершины рядом с треками: свитчер тот же, что на обычной карте
const { summitsVisible, readStoredSummitVisibility } = useMapSummits()

// Снимки всех треков показанного пользователя, у которых есть координаты.
// В обзоре всех треков — фото видимых треков всех авторов из bbox-ответа
const mapPhotos = computed(() =>
  isAllTracksMode.value
    ? viewPhotos.value.filter((photo) => !photo.groupId)
    : placedActivePhotos.value.filter((photo) => !photo.groupId)
)

// Группы фото есть только у показанного пользователя: в общем плане их нет
const mapGroups = computed(() => (isAllTracksMode.value ? [] : activeGroups.value))

// Снимок, открытый на весь экран: null — модалка закрыта
const lightboxPhoto = ref(null)
// Крестик модалки: на него переводим фокус при открытии
const lightboxCloseEl = ref(null)
// overflow страницы до открытия модалки — возвращаем его при закрытии
let previousOverflow = ''
// overflow страницы до входа в полный экран — возвращаем его при выходе
let previousFullscreenOverflow = ''

// Модалка листает ту же ленту, что и стрелки в превью: последовательность одного
// трека. position/total — счётчик «3 / 12». Лента закольцована: после последнего
// снимка «следующее» открывает первый и наоборот. Фото вне ленты (index -1) —
// без стрелок
const lightbox = computed(() => {
  const { items, index, prev, next } = photoSequence(mapPhotos.value, lightboxPhoto.value)
  const found = index >= 0

  return {
    photo: lightboxPhoto.value,
    prev,
    next,
    position: found ? index + 1 : 0,
    total: found ? items.length : 0
  }
})

// Клик по снимку в превью — фото на весь экран. Камеру не двигаем: за модалкой не видно
async function openLightbox(photo) {
  lightboxPhoto.value = photo

  // Фокус в модалку: с клавиатуры крестик и стрелки доступны сразу
  await nextTick()
  lightboxCloseEl.value?.focus()
}

function closeLightbox() {
  lightboxPhoto.value = null
}

// Пока модалка открыта, страница под ней не прокручивается (как в 3D-окне трека)
watch(lightboxPhoto, (photo) => {
  if (photo) {
    previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return
  }

  document.body.style.overflow = previousOverflow
})

// Стрелка в модалке: только листание, превью на карте остаётся прежним
function stepLightbox(direction) {
  const photo = direction > 0 ? lightbox.value.next : lightbox.value.prev

  if (photo) lightboxPhoto.value = photo
}

// Поле комментария внутри модалки: стрелки в нём двигают курсор, а не листают фото
function isTypingTarget(target) {
  if (!target || typeof target !== 'object') return false

  return (
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'INPUT' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  )
}

// Пока модалка открыта, клавиши работают на неё: Escape закрывает, ←/→ листают
function onLightboxKeydown(event) {
  if (!lightboxPhoto.value) return

  if (event.key === 'Escape') {
    closeLightbox()

    return
  }

  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  if (isTypingTarget(event.target)) return

  // Иначе стрелки прокручивают страницу под модалкой
  event.preventDefault()
  stepLightbox(event.key === 'ArrowRight' ? 1 : -1)
}

// Полный экран 3D-обзора: компонент растягивается на всё окно (см.
// .all-tracks-3d--fullscreen), страница под ним не прокручивается. Это не
// Fullscreen API, а position: fixed — вид тот же, но браузер не спрашивает
// разрешений, и на телефонах, где полный экран для элементов недоступен,
// режим работает так же
function setFullscreen(value) {
  const next = Boolean(value)

  if (next === isFullscreen.value) return

  // Прокрутку страницы возвращаем ровно в то состояние, что было до входа.
  // Модалка фото поверх полного экрана сохраняет и возвращает своё значение,
  // поэтому порядок «вошли в полный экран → открыли фото» разблокировку не ломает
  if (next) {
    previousFullscreenOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  } else {
    document.body.style.overflow = previousFullscreenOverflow
  }

  isFullscreen.value = next

  // Площадь карты изменилась, и фокус переезжает на кнопку нового режима
  nextTick(() => {
    // MapLibre пересчитывает размер полотна после раскладки, иначе canvas
    // остаётся прежним и кадр растягивается
    map?.resize()
    // focus({ preventScroll }) — страница под картой не должна прыгать
    ;(next ? fsExitEl.value : fsOpenEl.value)?.focus({ preventScroll: true })
  })
}

// Escape выходит из полного экрана. Клавишу у него забирает открытая модалка
// фото: она закрывается первой (см. onLightboxKeydown)
function onFullscreenKeydown(event) {
  if (event.key !== 'Escape' || !isFullscreen.value) return
  if (lightboxPhoto.value) return

  setFullscreen(false)
}

function destroyPhotoMarkers() {
  for (const marker of photoMarkers.values()) marker.remove()
  for (const marker of photoGroupMarkers.values()) marker.remove()

  photoMarkers.clear()
  photoGroupMarkers.clear()
  photoPopup?.remove()
  photoPopup = null
}

// Шеврон стрелки рисуем линией: текстовый символ в системных шрифтах мелкий
function photoNavIcon(direction) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')

  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', '16')
  svg.setAttribute('height', '16')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')

  path.setAttribute('d', direction === 'next' ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7')
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', 'currentColor')
  path.setAttribute('stroke-width', '3')
  path.setAttribute('stroke-linecap', 'round')
  path.setAttribute('stroke-linejoin', 'round')
  svg.append(path)

  return svg
}

// Стрелка превью: соседний снимок того же трека. Полупрозрачная — кадр не закрывает
function photoNavButton(direction, photo) {
  const button = document.createElement('button')

  button.type = 'button'
  button.className = `all-tracks-3d__photo-popup-nav all-tracks-3d__photo-popup-nav--${direction}`
  button.title = direction === 'next' ? 'Следующее фото' : 'Предыдущее фото'
  button.setAttribute('aria-label', button.title)
  button.append(photoNavIcon(direction))
  button.addEventListener('click', (event) => {
    // Клик по стрелке — не клик по карте: превью не должно закрыться
    event.stopPropagation()
    goToPhoto(photo)
  })

  return button
}

// Переход по стрелке: открываем превью соседнего снимка и подводим к нему карту
function goToPhoto(photo) {
  if (!map) return

  // Облёт сам ведёт камеру — стрелка его останавливает, как перетаскивание карты
  stopFlightAnim()
  openPhotoPopup(photo, [photo.lng, photo.lat])
  map.easeTo({
    center: [photo.lng, photo.lat],
    zoom: Math.max(map.getZoom(), PHOTO_ZOOM),
    duration: 600
  })
}

function photoPopupContent(photo) {
  const root = document.createElement('div')

  root.className = 'all-tracks-3d__photo-popup'

  // Кадр со стрелками листания по бокам
  const figure = document.createElement('div')

  figure.className = 'all-tracks-3d__photo-popup-figure'

  const image = document.createElement('img')

  image.className = 'all-tracks-3d__photo-popup-image'
  image.src = photo.thumbUrl
  image.alt = photo.caption ? `Фото: ${photo.caption}` : 'Фото'
  image.loading = 'lazy'
  // Снимок открывает себя на весь экран — и мышью, и с клавиатуры
  image.title = 'Открыть на весь экран'
  image.tabIndex = 0
  image.setAttribute('role', 'button')
  image.setAttribute('aria-label', 'Открыть фото на весь экран')
  image.addEventListener('click', (event) => {
    // Клик по снимку не закрывает превью: после модалки возвращаемся к нему же
    event.stopPropagation()
    openLightbox(photo)
  })
  image.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return

    event.preventDefault()
    openLightbox(photo)
  })
  figure.append(image)

  // Стрелки листают ленту по кругу: есть, пока в ленте больше одного снимка
  const { prev, next } = photoNeighbours(mapPhotos.value, photo)

  if (prev) figure.append(photoNavButton('prev', prev))
  if (next) figure.append(photoNavButton('next', next))

  root.append(figure)

  if (photo.caption) {
    const caption = document.createElement('p')

    caption.className = 'all-tracks-3d__photo-popup-caption'
    caption.textContent = photo.caption
    root.append(caption)
  }

  return root
}

function groupPopupContent(group) {
  const root = document.createElement('div')

  root.className = 'all-tracks-3d__photo-popup'

  const title = document.createElement('p')

  title.className = 'all-tracks-3d__photo-popup-caption'
  title.textContent = group.name || 'Группа фото'
  root.append(title)

  const list = document.createElement('div')

  list.className = 'all-tracks-3d__photo-popup-list'

  for (const photo of photosOfActiveGroup(group.id)) {
    const link = document.createElement('a')

    link.href = photo.photoUrl
    link.target = '_blank'
    link.rel = 'noopener'
    link.title = photo.caption || 'Открыть фото'

    const image = document.createElement('img')

    image.src = photo.thumbUrl
    image.alt = photo.caption ? `Фото: ${photo.caption}` : 'Фото'
    image.loading = 'lazy'
    link.append(image)
    list.append(link)
  }

  root.append(list)

  return root
}

function openPhotoPopup(photo, lngLat) {
  closeLineCommentPopup()
  photoPopup?.remove()
  // Кнопка закрытия в превью фото не нужна: карта закрывает его кликом.
  // className — карточка превью: у неё свой стеклянный ободок и padding 5px
  photoPopup = new maplibregl.Popup({
    closeButton: false,
    className: 'all-tracks-3d__photo-popup-card',
    offset: 24,
    maxWidth: '260px'
  })
    .setLngLat(lngLat)
    .setDOMContent(photoPopupContent(photo))
    .addTo(map)
}

function createPhotoMarker(photo) {
  const element = document.createElement('button')

  element.type = 'button'
  element.className = 'all-tracks-3d__photo-marker'
  element.title = photo.caption || 'Фото'

  const image = document.createElement('img')

  image.src = photo.thumbUrl
  image.alt = photo.caption ? `Фото: ${photo.caption}` : 'Фото'
  image.loading = 'lazy'
  element.append(image)

  element.addEventListener('click', (event) => {
    event.stopPropagation()
    openPhotoPopup(photo, [photo.lng, photo.lat])
  })

  const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
    .setLngLat([photo.lng, photo.lat])
    .addTo(map)

  photoMarkers.set(photo.id, marker)
}

function createGroupMarker(group) {
  const element = document.createElement('button')

  element.type = 'button'
  element.className = 'all-tracks-3d__photo-group'
  element.textContent = `Группа: ${group.photosCount} фото`

  element.addEventListener('click', (event) => {
    event.stopPropagation()

    photoPopup?.remove()
    photoPopup = new maplibregl.Popup({ offset: 24, maxWidth: '280px' })
      .setLngLat([group.centerLng, group.centerLat])
      .setDOMContent(groupPopupContent(group))
      .addTo(map)
  })

  const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
    .setLngLat([group.centerLng, group.centerLat])
    .addTo(map)

  photoGroupMarkers.set(group.id, marker)
}

// Подпись состояния: видимость, состав фото и групп. Пока она не меняется, маркеры
// не пересобираются — зум и перетаскивание не тормозят
function photoMarkersState() {
  // Фото скрыли свитчером — маркеров нет
  const hidden = !photosVisible.value

  return [
    hidden ? 'hidden' : 'shown',
    hidden ? '' : mapPhotos.value.map((photo) => photo.id).join(','),
    hidden ? '' : mapGroups.value.map((group) => `${group.id}:${group.photosCount}`).join(',')
  ].join('|')
}

function updatePhotoMarkers(force = false) {
  if (!map || !maplibregl) return

  const signature = photoMarkersState()
  if (!force && signature === photoMarkersSignature) return

  photoMarkersSignature = signature
  destroyPhotoMarkers()

  if (!photosVisible.value) return

  for (const photo of mapPhotos.value) createPhotoMarker(photo)

  for (const group of mapGroups.value) {
    if (group.centerLat === null || group.centerLng === null) continue

    createGroupMarker(group)
  }
}

// Пересобрать маркеры при смене данных фото (в том числе при выборе другого
// пользователя в блоке справа, входе в обзор всех треков и приходе bbox-ответа)
// и их видимости
watch(mapPhotos, () => updatePhotoMarkers())
watch(mapGroups, () => updatePhotoMarkers())
watch(photosVisible, () => updatePhotoMarkers())

// Свитчер «Вершины» переключили — метки вершин снимаем или ставим заново.
// Здесь, а не рядом с createSummitLabels: там summitsVisible ещё не объявлен
watch(summitsVisible, () => createSummitLabels(), { flush: 'post' })

// --- Комментарии к точкам трека ---------------------------------------------
// Точка на линии выбранного трека: второй клик по нему открывает подсказку,
// а она — боковую панель обсуждения (та же, что на обычной карте)
function closeCommentPanel() {
  commentPanel.value = null
}

async function onCommentsChanged() {
  const target = commentPanel.value
  if (target?.trackId) await loadSummary(target.trackId, { force: true })
}

// Ближайшая точка трека к клику; рядом с существующим обсуждением (30 м)
// присоединяемся к нему, а не создаём новую ветку
function commentPointAt(trackId, segments, lat, lon) {
  const nearest = segments?.length
    ? nearestTrackPoint(segments, lat, lon)
    : null
  const base = nearest ?? { lat, lon, distanceM: 0 }
  const points = summaryOf(trackId).points ?? []
  const snapped = nearestCommentPoint(points, base.lat, base.lon, COMMENT_POINT_SNAP_M)

  if (snapped) {
    return {
      lat: snapped.lat,
      lon: snapped.lon,
      distanceM: snapped.distanceM,
      pointKey: snapped.pointKey,
      count: snapped.count
    }
  }

  return {
    lat: base.lat,
    lon: base.lon,
    distanceM: base.distanceM,
    pointKey: commentPointKey(base.lat, base.lon),
    count: 0
  }
}

function openPointComments(trackId, point) {
  if (!trackId) return

  const lat = Number(point?.lat)
  const lon = Number(point?.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return

  const rawDistance = point?.distanceM
  const distanceM =
    rawDistance === null || rawDistance === undefined ? null : Number(rawDistance)

  closeLineCommentPopup()
  photoPopup?.remove()
  photoPopup = null
  commentPanel.value = {
    trackId,
    targetType: COMMENT_TARGET_POINT,
    pointKey: point.pointKey || commentPointKey(lat, lon),
    lat,
    lon,
    distanceM: Number.isFinite(distanceM) ? distanceM : null
  }
  loadSummary(trackId)
}

function closeLineCommentPopup() {
  if (!lineCommentPopup) return

  const popup = lineCommentPopup
  lineCommentPopup = null
  popup.remove()
}

function openLineCommentPrompt(track, lngLat, segments) {
  if (!map || !maplibregl || !track?.id) return

  stopFlightAnim()
  clearHover()
  closeLineCommentPopup()
  photoPopup?.remove()
  photoPopup = null

  const point = commentPointAt(track.id, segments, lngLat.lat, lngLat.lng)
  const root = document.createElement('div')

  root.className = 'all-tracks-3d__line-comment'

  const hint = document.createElement('p')

  hint.className = 'all-tracks-3d__line-comment-hint'
  hint.textContent = point.count > 0
    ? `Здесь уже есть обсуждение · ${point.count}`
    : 'Точка на треке'
  root.append(hint)

  const button = document.createElement('button')

  button.type = 'button'
  button.className = 'all-tracks-3d__line-comment-button'
  button.textContent = 'Комментировать это место'
  button.addEventListener('click', (event) => {
    event.stopPropagation()
    closeLineCommentPopup()
    openPointComments(track.id, point)
  })
  root.append(button)

  const popup = new maplibregl.Popup({
    closeButton: false,
    className: 'all-tracks-3d__line-comment-card',
    offset: 12,
    maxWidth: '240px'
  })
    .setLngLat(lngLat)
    .setDOMContent(root)

  popup.on('close', () => {
    if (lineCommentPopup === popup) lineCommentPopup = null
  })
  lineCommentPopup = popup
  popup.addTo(map)
}

function destroyPointCommentMarkers() {
  for (const marker of pointCommentMarkers.values()) marker.remove()

  pointCommentMarkers.clear()
}

function updatePointCommentMarkers() {
  destroyPointCommentMarkers()

  if (!map || !maplibregl) return

  const track = selectedTrack.value
  if (!track) return

  for (const point of summaryOf(track.id).points ?? []) {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue

    const element = document.createElement('button')

    element.type = 'button'
    element.className = 'all-tracks-3d__comment-marker'
    element.textContent = String(point.count)
    element.title = `Комментарии к точке: ${point.count}`
    element.setAttribute('aria-label', `Комментарии к точке: ${point.count}`)
    element.addEventListener('click', (event) => {
      event.stopPropagation()
      openPointComments(track.id, point)
    })

    const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
      .setLngLat([point.lon, point.lat])
      .addTo(map)

    pointCommentMarkers.set(
      point.pointKey ?? `${point.lat},${point.lon}`,
      marker
    )
  }
}

// Маркеры выбранного трека пересобираются при смене выделения, приходе сводки
// и готовности карты
watch(
  [() => selectedId.value, () => commentSummaries.value, isMapReady],
  () => updatePointCommentMarkers(),
  { flush: 'post' }
)

// Трек под точкой экрана: queryRenderedFeatures по двум слоям линий
function trackAt(point) {
  if (!map) return null

  const features = map.queryRenderedFeatures(point, { layers: LINE_LAYERS })
  const id = features[0]?.properties?.id

  return tracks.value.find((track) => track.id === id) ?? null
}

// Подпись под курсором: название и дата. Текст, а не HTML: setText экранирует разметку
function hoverText(track) {
  const date = formatDate(track)
  const owner = isAllTracksMode.value ? String(track.ownerName ?? '').trim() : ''

  return [track.name, owner, date].filter(Boolean).join(' · ')
}

function clearHover() {
  if (map) map.getCanvas().style.cursor = ''

  hoverPopup?.remove()
  hoverPopup = null
}

function onMapHover(event) {
  if (!map || lineCommentPopup) return

  const track = trackAt(event.point)

  if (!track) {
    clearHover()
    return
  }

  map.getCanvas().style.cursor = 'pointer'

  if (!hoverPopup) {
    hoverPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: 'all-tracks-3d__tooltip'
    })
  }

  // setText экранирует разметку: название трека приходит от пользователя
  hoverPopup.setLngLat(event.lngLat).setText(hoverText(track))

  // addTo повторно не вызываем: у уже открытой подсказки хватает новых координат
  if (!hoverPopup.isOpen()) hoverPopup.addTo(map)
}

// Клик по линии выделяет трек и открывает карточку, клик по пустому месту — снимает.
// Повторный клик по уже выбранной линии открывает комментарий к точке на ней.
// Трек выделен строкой списка (карточки нет) — первый клик по линии возвращает карточку
async function onMapClick(event) {
  const track = trackAt(event.point)

  if (!track) {
    closeLineCommentPopup()
    clearSelection()

    return
  }

  if (selectedId.value === track.id) {
    if (cardDismissedId.value === track.id) {
      closeLineCommentPopup()
      cardDismissedId.value = null

      return
    }

    const segments = await ensureGeometry(track.id)
    if (isUnmounted || selectedId.value !== track.id || !segments.length) return

    openLineCommentPrompt(track, event.lngLat, segments)

    return
  }

  closeLineCommentPopup()
  selectTrackFromMap(track.id)
}

// Пролёт: точки выбранного трека докачиваем только по нажатию кнопки
async function toggleFlight() {
  if (isFlying.value) {
    stopFlightAnim()

    return
  }

  const track = selectedTrack.value

  // Двойное нажатие, пока грузится геометрия, не должно запускать пролёт дважды
  if (!track || isPreparingFlight.value) return

  isPreparingFlight.value = true

  try {
    const segments = await ensureGeometry(track.id)

    if (isUnmounted || !segments.length) return

    clearHover()
    toggleFlightAnim()
  } finally {
    isPreparingFlight.value = false
  }
}

// Стиль 3D-карты: общая основа (OSM, высоты, тени, небо) плюс линии всех треков
function mapStyle() {
  const widths = scaledLineWidths()

  return map3dStyle({
    elevationUrl: ELEVATION_URL,
    withFlightCursor: true,
    sources: { [SOURCE_ID]: { type: 'geojson', data: trackFeatures.value } },
    layers: [
      // Мягкое свечение цветом трека — снизу, вокруг ободка: издалека линии
      // собираются в заметные цветные «ручьи» даже на светлом рельефе
      {
        id: GLOW_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': widths.glow,
          'line-opacity': GLOW_OPACITY,
          'line-blur': 4
        }
      },
      // Белая обводка под линией: цветная линия читается на любом рельефе
      {
        id: CASING_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': widths.casing,
          'line-opacity': CASING_OPACITY
        }
      },
      {
        id: LINE_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': widths.line,
          'line-opacity': LINE_OPACITY
        }
      }
    ]
  })
}

// Рельеф не пришёл: сообщение, плоская карта с треками без 3D и теней
function onReliefFail() {
  stopFlightAnim()
  isMapReady.value = true

  if (!map) return

  try {
    if (map.getLayer('hillshade')) map.removeLayer('hillshade')

    map.setTerrain(null)
    // Без рельефа наклон только мешает: показываем треки сверху.
    // В обзоре всех треков вид пользователя не сбрасываем
    if (!isAllTracksMode.value) fitAll(400)
  } catch {
    // Стиль ещё не загрузился — рельефа в нём и не будет, сообщение уже показано
  }
}

// Карта готова, как только разобрался стиль: ждать все плитки рельефа нельзя
function prepareView() {
  if (viewPrepared || !map) return

  viewPrepared = true
  isMapReady.value = true
  // Иконка курсора нужна до первого пролёта: добавить её можно только по загруженному стилю
  addFlightCursorImage(map)
  applySelection()
  createLabels()
  updatePhotoMarkers(true)
  updatePointCommentMarkers()
  // Трек из адреса мог выделиться до поднятия карты — ставим камеру на него
  applyRouteTrack({ flyToSelected: true })
  startReliefTimer()
}

// Камера создаётся уже на объединённом bbox всех треков: лишний прыжок из
// начального вида отменял бы запросы плиток высот. Своих треков нет (режим всех
// треков или гость) — встаём туда, где смотрели обычную карту, чтобы обзор
// открылся тем же местом, и сразу наклонно; совсем без него — Кавказ на минимальном
// масштабе обзора всех треков, чтобы они загрузились сразу
function createMap() {
  const bounds = unionBounds(tracks.value.map(trackFitBounds))
  const handoff = mapHandoff.value

  map = new maplibregl.Map({
    container: containerEl.value,
    style: mapStyle(),
    ...(bounds
      ? {
          bounds,
          fitBoundsOptions: {
            padding: OVERVIEW_PADDING,
            pitch: OVERVIEW_PITCH,
            bearing: 0,
            maxZoom: MAX_TRACK_ZOOM,
            duration: 0
          }
        }
      : {
          ...(handoff
            ? { center: handoff.center, zoom: Math.min(handoff.zoom, MAX_TRACK_ZOOM) }
            : { center: [42.4453, 43.3499], zoom: ALL_TRACKS_MIN_ZOOM }),
          pitch: OVERVIEW_PITCH
        }),
    // До 85° камера может смотреть почти от горизонта
    maxPitch: 85,
    attributionControl: false
  })

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')
  map.addControl(
    new maplibregl.TerrainControl({ source: 'elevation', exaggeration: 1.3 }),
    'top-right'
  )
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right')

  map.on('style.load', prepareView)
  map.on('load', prepareView)

  // Наведение и клик — по слоям линий; подписи пересобираются при зуме
  map.on('mousemove', onMapHover)
  map.on('click', onMapClick)
  // Маркеры фото от масштаба не зависят, поэтому в зум только подписи
  map.on('zoom', () => {
    updateLabels()
  })
  map.on('moveend', () => {
    updateLabels()
    queryAllTracks()
  })

  // Рельеф: таймер ожидания плиток и счётчик ошибок — в общем композабле
  detachRelief = attachRelief(map)

  // Пользователь сам взялся за камеру — пролёт больше не нужен
  map.on('dragstart', stopFlightAnim)
  map.on('wheel', stopFlightAnim)
  map.on('dblclick', stopFlightAnim)
}

// Видимая область 3D-карты для bbox-запроса: тот же формат, что у обычной карты
function currentMapView() {
  if (!map) return null

  const bbox = bboxFromMaplibreBounds(map.getBounds())

  if (!bbox) return null

  return { bbox, zoom: map.getZoom() }
}

function queryAllTracks() {
  if (!map || !isAllTracksMode.value) return

  const view = currentMapView()

  if (view) scheduleView(view)
}

async function loadOverview() {
  if (isAllTracksMode.value) return

  isLoading.value = true

  try {
    tracks.value = await fetchTrackOverview(viewedUserId.value)
    authRequired.value = false
  } catch (error) {
    tracks.value = []

    if (isUnauthorized(error)) authRequired.value = true
    else loadError.value = toMessage(error, 'Не удалось загрузить треки')
  } finally {
    isLoading.value = false
  }
}

// Смена пользователя (блок справа) или повторная загрузка: выделение и докачанные
// точки прошлого набора треков больше не нужны
function resetTrackState() {
  closeLineCommentPopup()
  closeCommentPanel()
  cardDismissedId.value = null
  selectedId.value = null
  search.value = ''
  stopFlightAnim()
  clearHover()
  fullGeometry.clear()
  geometryRequests.clear()
}

// Сменился пользователь, чьи треки показываем: обновляем линии, подписи и камеру
async function reloadOverview() {
  resetTrackState()
  if (isAllTracksMode.value) return

  await loadOverview()

  if (isUnmounted) return

  applyTracks()
  // Адрес мог указывать на трек этого пользователя — открываем его снова
  applyRouteTrack()
  // А мог и на трек другого человека: ссылка с чужим владельцем проверяется здесь,
  // когда треки владельца из адреса уже пришли
  await applyRouteOwner()
}

// Новые треки в источнике карты. Карта могла ещё не подняться — тогда данные
// уже лежат в её стиле (см. mapStyle), и делать ничего не нужно.
// Камеру трогаем только когда набор треков новый: после удаления вид не сбрасываем
function applyTracks({ fit = true } = {}) {
  if (!map || !map.getSource(SOURCE_ID)) return

  // Данные источника обновляет applySelection: цвет выбранного трека лежит в фичах
  createLabels()
  applySelection()

  if (fit && !isAllTracksMode.value) fitAll(500)
}

// Свой трек, только что загруженный или нарисованный, должен быть виден: из обзора
// всех треков возвращаемся к своим, а в адресе оставляем открытый трек. Обычную
// загрузку своих треков и открытие трека из адреса выполнит onAllTracksModeChange
async function leaveAllTracksForOwnTrack(id) {
  if (!isAllTracksMode.value) return false

  clearActiveUser()

  const query = {
    ...route.query,
    [MODE_QUERY_KEY]: MODE_QUERY_3D,
    [ROUTE_TRACK_KEY]: id
  }

  delete query[ROUTE_USER_KEY]

  await router.replace({ query })
  setAllTracksMode(false)

  return true
}

// Вход в обзор всех треков: линии приходят из bbox-запроса, а не из обзора своих
async function onAllTracksModeChange() {
  resetTrackState()

  if (isAllTracksMode.value) {
    // Выбранный в блоке справа пользователь больше не ограничивает карту,
    // но запоминается: возврат к «Трекам пользователя» покажет его снова
    suspendActiveUser()
    // Обзор всех треков не привязан к одному треку: адрес чистим, чтобы
    // перезагрузка открыла тот же обзор, а не прежний трек
    clearTrackQuery()

    tracks.value = []
    applyTracks({ fit: false })
    updatePhotoMarkers()

    const view = currentMapView()

    if (view) activateView(view)

    return
  }

  deactivateView()
  tracks.value = []
  applyTracks({ fit: false })

  // Ссылка с владельцем главнее запомненного пользователя: показываем его треки,
  // а обзор перечитает watcher viewedUserId. Свой id в адресе — это «свои треки»
  const addressOwnerId = routeParam(ROUTE_USER_KEY)

  if (
    addressOwnerId &&
    addressOwnerId !== currentUserId.value &&
    activeUserId.value !== addressOwnerId
  ) {
    showUserTracks({ id: addressOwnerId })

    return
  }

  // Вернулись к трекам пользователя: показываем треки того, кого смотрели до входа
  // в обзор всех. Обзор другого пользователя перечитает watcher viewedUserId,
  // свои треки (и гостя) загружает обычная ветка ниже
  const rememberedId = takeRememberedUserId()
  if (rememberedId) showUserTracks({ id: rememberedId })

  if (rememberedId && viewedUserId.value) return

  isLoading.value = true
  await loadOverview()

  if (isUnmounted) return

  applyTracks()
  applyRouteTrack()
  await applyRouteOwner()
}

// Переименование прямо из списка: сервер меняет только название, поэтому список правим
// локально, а линии и подписи обновляем без сброса камеры
async function onRenameTrack({ id, name }) {
  if (renamingId.value) return

  renamingId.value = id
  loadError.value = ''

  let nextName = name
  try {
    const meta = await renameTrack(id, name)

    // Сервер мог обрезать слишком длинное имя — показываем то, что сохранилось
    if (typeof meta?.name === 'string' && meta.name) nextName = meta.name
  } catch (error) {
    loadError.value = toMessage(error, 'Не удалось переименовать трек')

    return
  } finally {
    renamingId.value = null
  }

  if (isUnmounted) return

  tracks.value = tracks.value.map((track) =>
    track.id === id ? { ...track, name: nextName } : track
  )

  // Подписи треков на карте — это его название: пересобираем их, но карту не приближаем
  applyTracks({ fit: false })
}

// Скачивание трека прямо из списка 3D-обзора: у своего GPX отдаётся по сессии,
// у чужого — по открытому адресу владельца (выбирает downloadTrackGpx), файл
// сохраняет браузер. Кнопка есть у всех строк списка
async function onDownloadTrack(track) {
  if (!track?.id) return

  loadError.value = ''

  try {
    await downloadTrackGpx(track)
  } catch (error) {
    loadError.value = toMessage(error, 'Не удалось скачать трек')
  }
}

// Редактор трека — тот же, что на обычной карте (components/TrackEditor.vue):
// полноэкранный слой со своей Leaflet-картой, поэтому MapLibre под ним не мешает.
// В 3D-обзоре он открывается только для ручного создания нового трека; чужие
// и свои существующие треки правим на карте или на странице трека
const editorTrack = ref(null)

function closeTrackEditor() {
  editorTrack.value = null
}

// Редактор сохранил трек или вернул оригинал: сервер пересобрал GPX и пересчитал
// метрики вместе с bbox и упрощённой линией. Геометрию линий и карточку берём из
// обзора заново — в ответе редактора этих полей нет, — а выделение, поиск и камеру
// оставляем как были: правка не должна сбрасывать вид на общий план
async function onTrackEdited({ meta, segments }) {
  if (!meta?.id) return

  // Трек, нарисованный вручную, в обзоре ещё не значится — выделять и обновлять
  // нужно именно его. Смотрим чужого пользователя: созданный трек принадлежит
  // текущему, поэтому сначала возвращаемся к своим — как после загрузки GPX
  const isNew = !tracks.value.some((track) => track.id === meta.id)

  if (isNew && isAllTracksMode.value) {
    await leaveAllTracksForOwnTrack(meta.id)

    return
  }

  if (isNew && viewedUserId.value) {
    showOwnTracks()

    return
  }

  // Докачанные точки этого трека устарели: в редакторе они уже новые
  if (Array.isArray(segments) && segments.length) fullGeometry.set(meta.id, segments)
  else fullGeometry.delete(meta.id)

  try {
    tracks.value = await fetchTrackOverview(viewedUserId.value)
  } catch (error) {
    loadError.value = toMessage(error, 'Не удалось обновить трек')
  }

  if (isUnmounted) return

  applyTracks({ fit: false })

  // Новый трек сразу открывается карточкой — так же, как после загрузки файла
  if (isNew) selectTrack(meta.id)

  // Фото после правки геометрии могли привязаться к другим точкам трека
  loadPhotos({ force: true })
}

// Пока карта открыта, пользователь мог выбрать другого человека в блоке справа:
// в 3D сразу показываем его треки — как и на обычной карте
// Сохранили выбранные файлы: обзор перечитываем — линии и строки списка берутся
// с сервера вместе с упрощённой геометрией. Смотрим чужого — сначала возвращаемся
// к своим трекам: загруженные принадлежат текущему пользователю
async function onDraftsSave() {
  const { added } = await saveDrafts()

  if (!added.length) return

  // Загруженный трек свой: из обзора всех треков возвращаемся к своим
  if (await leaveAllTracksForOwnTrack(added[0].id)) return

  if (viewedUserId.value) {
    // Обзор перечитает watcher viewedUserId — список своих треков придёт целиком
    showOwnTracks()

    return
  }

  await loadOverview()

  if (isUnmounted) return

  // Новый трек сразу выделяем: он же открывается карточкой, как и после загрузки
  // на обычной карте. Камера остаётся на общем плане, чтобы новый трек было видно
  cardDismissedId.value = null
  selectedId.value = added[0].id
  applyTracks()
}

// Ручное создание трека: тот же полноэкранный редактор (components/TrackEditor.vue),
// только пустой — сохранение в нём создаёт новый трек. Кнопка стоит рядом с загрузкой
// GPX: оба пути добавляют трек, не выходя из 3D-обзора
function openNewTrackEditor() {
  if (authRequired.value) return

  // Пока открыт редактор, облёт по выбранному треку не нужен
  stopFlightAnim()
  editorTrack.value = { id: '', name: '' }
}

watch(viewedUserId, () => {
  // Выбор человека в блоке справа выводит из обзора всех треков
  if (isAllTracksMode.value) {
    if (viewedUserId.value) setAllTracksMode(false)

    return
  }

  reloadOverview()
})

// Клик по автору в карточке трека, в списке или в окне участников: показываем все
// треки этого автора. Из обзора всех треков выходим и пишем владельца в адрес —
// ссылка на его треки откроется и после перезагрузки. Поиск сбрасываем
function openOwnerTracks(target) {
  const ownerId = target?.ownerId
  if (!ownerId) return

  search.value = ''

  if (isAllTracksMode.value) setAllTracksMode(false)

  if (ownerId === currentUserId.value) {
    showOwnTracks()

    return
  }

  if (viewedUserId.value === ownerId) return

  const query = { ...route.query, [ROUTE_USER_KEY]: ownerId }
  delete query[ROUTE_TRACK_KEY]

  if (
    routeParam(ROUTE_USER_KEY) !== ownerId ||
    routeParam(ROUTE_TRACK_KEY)
  ) {
    router.replace({ query })
  }

  showUserTracks({ id: ownerId })
}

// Участие в треке из карточки: в своём обзоре список меняется (заявка или
// выход из участников), в обзоре всех треков строки чужих треков не трогаем.
// Счётчик треков в блоке пользователей обновляем в обоих режимах
async function onParticipationChanged() {
  await loadUsers()

  if (isAllTracksMode.value) return

  await reloadOverview()
}

// Треки видимой области пришли из bbox-запроса — обновляем линии и карточку
watch(viewTracks, (list) => {
  if (!isAllTracksMode.value) return

  tracks.value = list

  if (selectedId.value && !list.some((track) => track.id === selectedId.value)) {
    closeLineCommentPopup()
    closeCommentPanel()
    cardDismissedId.value = null
    selectedId.value = null
    stopFlightAnim()
  }

  applyTracks({ fit: false })
})

watch(isAllTracksMode, onAllTracksModeChange, { flush: 'post' })

// Поменяли цвета или ширину линий в настройках профиля — обновляем цвета фич и стили
watch(
  () => [
    profileMapStyle.value.selectedColor,
    profileMapStyle.value.otherColor,
    profileMapStyle.value.width
  ],
  () => applySelection(),
  { flush: 'post' }
)

// Адрес поправили вручную или вернулись кнопкой «назад» — открываем трек оттуда.
// Ссылка на трек или владельца главнее обзора всех треков: выходим из него, а
// загрузку и открытие сделает onAllTracksModeChange. flush: 'post' — выделение
// и подписи должны встать уже на готовой карте
watch(
  () => [routeParam(ROUTE_USER_KEY), routeParam(ROUTE_TRACK_KEY)].join('|'),
  async () => {
    if (
      isAllTracksMode.value &&
      (routeParam(ROUTE_TRACK_KEY) || routeParam(ROUTE_USER_KEY))
    ) {
      setAllTracksMode(false)

      return
    }

    applyRouteTrack()
    // Трек мог оказаться чужим: тогда треки владельца придут из адреса или от сервера
    await applyRouteOwner()
  },
  { flush: 'post' }
)

onMounted(async () => {
  // Клавиши модалки фото: слушаем всё время, обработчик сам проверяет, открыта ли она
  window.addEventListener('keydown', onLightboxKeydown)
  // Escape выходит из полного экрана (модалка фото забирает клавишу первой)
  window.addEventListener('keydown', onFullscreenKeydown)
  // Выбранную видимость фото читаем до первой отрисовки маркеров, чтобы карта
  // сразу открывалась в сохранённом состоянии. Фото грузим параллельно с треками:
  // маркеры появятся, как только придут данные (см. updatePhotoMarkers)
  readStoredPhotoVisibility()
  readStoredSummitVisibility()
  loadPhotos()

  // Ссылка на трек или владельца главнее обзора всех треков: выходим из него,
  // чтобы открыть указанное. Загрузку и открытие сделает watcher режима
  const routeOverridesAll =
    isAllTracksMode.value &&
    Boolean(routeParam(ROUTE_TRACK_KEY) || routeParam(ROUTE_USER_KEY))

  if (routeOverridesAll) setAllTracksMode(false)

  if (isAllTracksMode.value) {
    isLoading.value = false
  } else if (!routeOverridesAll) {
    await loadOverview()

    if (isUnmounted) return

    // Открытый трек из адреса (?mode=3d&track=<id>) выделяем сразу: линия и подпись
    // станут активными вместе с картой, а камеру наведём в prepareView
    applyRouteTrack()

    // Трека не нашлось среди своих: по ссылке он может быть чужим — показываем треки
    // его владельца (гостю они тоже открыты), трек выделится, когда они придут
    await applyRouteOwner()

    if (isUnmounted) return
  }

  try {
    // maplibre-gl грузим только на клиенте и только в этом режиме
    maplibregl = await loadMapLibre()
  } catch {
    mapError.value = 'Не удалось загрузить 3D-карту'

    return
  }

  if (isUnmounted) return

  try {
    createMap()
  } catch {
    mapError.value = 'Не удалось загрузить 3D-карту'

    return
  }

  // Карта поднялась уже в режиме всех треков — грузим её видимую область
  if (isAllTracksMode.value) {
    const view = currentMapView()

    if (view) activateView(view)
  }
})

onBeforeUnmount(() => {
  isUnmounted = true
  deactivateView()
  stopFlightAnim()
  clearHover()
  destroyLabels()
  destroyPhotoMarkers()
  destroyPointCommentMarkers()
  closeLineCommentPopup()
  window.removeEventListener('keydown', onLightboxKeydown)
  window.removeEventListener('keydown', onFullscreenKeydown)
  // Модалку или полный экран могли закрыть не мы: страница не должна остаться
  // заблокированной. Полный экран вложен в страницу целиком, поэтому его
  // сохранённое значение и возвращаем, если вышли из режима вместе с компонентом
  document.body.style.overflow = isFullscreen.value
    ? previousFullscreenOverflow
    : previousOverflow
  detachRelief?.()
  detachRelief = null

  // WebGL-контексты не должны копиться: при выходе из режима карта удаляется целиком
  if (map) {
    map.remove()
    map = null
  }
})
</script>

<template>
  <div class="all-tracks-3d" :class="{ 'all-tracks-3d--fullscreen': isFullscreen }">
    <div class="all-tracks-3d__toolbar">
      <div class="all-tracks-3d__actions">
        <!-- Загрузка GPX: та же кнопка и та же панель черновиков, что на обычной
             карте, — треки можно добавить, не выходя из 3D-обзора -->
        <button
          type="button"
          class="all-tracks-3d__action all-tracks-3d__action--primary"
          :disabled="isParsing || isUploading || authRequired"
          :title="authRequired ? 'Войдите, чтобы загружать треки' : undefined"
          @click="openFileDialog(uploadInputEl)"
        >
          {{ uploadButtonLabel }}
        </button>
        <input
          ref="uploadInputEl"
          class="all-tracks-3d__upload-input"
          type="file"
          accept=".gpx,application/gpx+xml"
          multiple
          @change="onFileChange"
        >
        <!-- Второй способ добавить трек: нарисовать его вручную в том же редакторе,
             что и правка точек, — файл для этого не нужен -->
        <button
          type="button"
          class="all-tracks-3d__action"
          :disabled="authRequired"
          :title="authRequired ? 'Войдите, чтобы создавать треки' : undefined"
          @click="openNewTrackEditor"
        >
          Создать трек
        </button>
      </div>

      <!-- Чьи треки на карте: на обычной карте это видно в блоке справа, здесь — строкой.
           Гостю «Мои треки» нечего вернуть, поэтому кнопка просто сбрасывает выбор -->
      <p v-if="viewedUser" class="all-tracks-3d__owner">
        Треки: {{ viewedUser.name || viewedUser.username }}
        <button type="button" class="all-tracks-3d__owner-reset" @click="showOwnTracks">
          {{ currentUserId ? 'Мои треки' : 'Сбросить' }}
        </button>
      </p>

      <!-- Легенды нет: все треки одного цвета, цвет здесь ничего не кодирует -->

      <!-- Переключатель видов и полный экран справа: свитчеры фото и вершин стоят
           не здесь, а поверх самой карты (см. ниже) — как на обычной карте -->
      <div class="all-tracks-3d__toolbar-right">
        <!-- Тот же переключатель видов, что и на обычной карте: режим сохраняется за ним -->
        <MapViewModes
          class="all-tracks-3d__modes"
          :mode="VIEW_3D_TRACKS"
          @change="onViewModeChange"
        />

        <!-- Карта во весь экран: 3D-обзор растягивается на всё окно, список треков
             убирается. Выход — кнопка на самой карте и Escape, поэтому здесь её нет -->
        <button
          v-if="!isFullscreen"
          ref="fsOpenEl"
          type="button"
          class="all-tracks-3d__icon-button"
          title="Открыть карту во весь экран"
          aria-label="Открыть карту во весь экран"
          @click="setFullscreen(true)"
        >
          <svg class="all-tracks-3d__icon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </div>
    </div>

    <!-- Ошибка чтения файлов и черновики выбранных треков: та же панель, что и на
         обычной карте (components/TrackDrafts.vue) -->
    <p v-if="uploadError" class="all-tracks-3d__upload-error" role="alert">
      {{ uploadError }}
    </p>

    <TrackDrafts
      v-if="uploadDrafts.length"
      :drafts="uploadDrafts"
      :is-saving="isUploading"
      @rename="onDraftRename"
      @date="onDraftDate"
      @save="onDraftsSave"
      @cancel="cancelDrafts"
    />

    <div class="all-tracks-3d__body">
      <div class="all-tracks-3d__map-wrap">
        <div ref="containerEl" class="all-tracks-3d__map" />

        <!-- Фото и вершины скрывают и показывают общими свитчерами: те же, что на
             обычной карте, — выбор общий и сохраняется. Стоят «таблетками» поверх
             самой карты, справа сверху, как на карте трека (components/TrackMap.vue) -->
        <div class="all-tracks-3d__switches">
          <PhotoVisibilitySwitch variant="floating" />
          <SummitVisibilitySwitch variant="floating" />
        </div>

        <!-- Выход из полного экрана — на самой карте, справа сверху. Подпись есть
             на широких экранах, на узких остаётся иконка: подсказки сверху стоят
             по центру и место под кнопку не занимают -->
        <button
          v-if="isFullscreen"
          ref="fsExitEl"
          type="button"
          class="all-tracks-3d__fs-exit"
          title="Выйти из полного экрана (Esc)"
          aria-label="Выйти из полного экрана"
          @click="setFullscreen(false)"
        >
          <svg class="all-tracks-3d__icon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span class="all-tracks-3d__fs-exit-label">Выйти из полного экрана</span>
        </button>

        <div v-if="hintsVisible" class="all-tracks-3d__hints">
          <p v-if="isLoadingNow && !isFullscreen" class="all-tracks-3d__hint">Загружаем треки…</p>
          <p v-else-if="!isMapReady && !mapError && !isFullscreen" class="all-tracks-3d__hint">
            Загружаем 3D-карту…
          </p>
          <p v-if="mapError" class="all-tracks-3d__hint all-tracks-3d__hint--error" role="alert">
            {{ mapError }}
          </p>
          <!-- Рельеф не пришёл: 3D и тени выключены, карта с треками осталась -->
          <p v-if="reliefError" class="all-tracks-3d__hint all-tracks-3d__hint--error" role="alert">
            {{ reliefError }}
          </p>
          <p v-if="loadErrorNow" class="all-tracks-3d__hint all-tracks-3d__hint--error" role="alert">
            {{ loadErrorNow }}
            <button
              v-if="isAllTracksMode"
              type="button"
              class="all-tracks-3d__all-retry"
              @click="retryView"
            >
              Повторить
            </button>
          </p>
          <p v-if="isAllTracksMode && isViewZoomTooLow" class="all-tracks-3d__hint">
            Приблизьте карту, чтобы увидеть треки всех
            пользователей
          </p>
          <p
            v-else-if="
              isAllTracksMode &&
              !isViewLoading &&
              !viewError &&
              tracks.length &&
              tracks.length !== viewTotal
            "
            class="all-tracks-3d__hint"
          >
            Показано {{ tracks.length }} из {{ viewTotal }}
            <template v-if="viewTruncated"> — приблизьте карту, чтобы увидеть остальные</template>
          </p>
          <p v-if="authRequired && !isFullscreen" class="all-tracks-3d__hint">
            Треки и фото можно смотреть без входа: выберите пользователя в блоке
            «Пользователи» или откройте ссылку на трек. Загружать свои треки и фотографии
            можно после входа.
            <NuxtLink class="all-tracks-3d__link" :to="{ path: '/login', query: route.query }">
              Войти
            </NuxtLink>
          </p>
        </div>

        <!-- Пустое состояние: треков нет — никаких ошибок, только подсказка -->
        <div
          v-if="!isAllTracksMode && !isLoading && !authRequired && !loadError && !tracks.length"
          class="all-tracks-3d__empty"
        >
          <p class="all-tracks-3d__empty-text">
            <template v-if="viewedUser">
              У пользователя {{ viewedUser.name || viewedUser.username }} пока нет треков.
            </template>
            <template v-else>
              Треков пока нет. Загрузите GPX на карте — здесь они появятся все сразу в 3D.
            </template>
          </p>
          <button type="button" class="all-tracks-3d__button" @click="emit('show-map')">
            Открыть карту
          </button>
        </div>

        <!-- Карточка выбранного трека. Строка списка её не открывает — карточка
             появляется по клику по линии или подписи на самой карте (см. cardDismissedId) -->
        <section
          v-if="cardTrack"
          class="all-tracks-3d__card"
          :aria-label="`Трек ${selectedTrack.name}`"
        >
          <h2 class="all-tracks-3d__card-title">
            <NuxtLink
              class="all-tracks-3d__card-title-link"
              :to="trackPageLink(selectedTrack)"
              :title="`Открыть страницу трека ${selectedTrack.name}`"
              :aria-label="`Открыть страницу трека ${selectedTrack.name}`"
            >
              {{ selectedTrack.name }}
            </NuxtLink>
          </h2>
          <button
            type="button"
            class="all-tracks-3d__button all-tracks-3d__button--compact all-tracks-3d__button--close all-tracks-3d__card-close"
            aria-label="Снять выделение"
            @click="clearSelection"
          >
            ×
          </button>
          <p
            v-if="(isAllTracksMode || viewedUser) && selectedTrack.ownerName"
            class="all-tracks-3d__card-owner"
          >
            Автор:
            <NuxtLink
              v-if="selectedTrack.ownerUsername && !selectedTrack.ownerProfileHidden"
              class="all-tracks-3d__card-owner-link"
              :to="`/u/${encodeURIComponent(selectedTrack.ownerUsername)}`"
              :title="`Открыть профиль ${selectedTrack.ownerName}`"
              :aria-label="`Открыть профиль ${selectedTrack.ownerName}`"
            >
              {{ selectedTrack.ownerName }}
            </NuxtLink>
            <button
              v-else-if="selectedTrack.ownerId && !selectedTrack.ownerProfileHidden"
              type="button"
              class="all-tracks-3d__card-owner-link"
              :title="`Открыть треки пользователя ${selectedTrack.ownerName}`"
              :aria-label="`Открыть треки пользователя ${selectedTrack.ownerName}`"
              @click="openOwnerTracks(selectedTrack)"
            >
              {{ selectedTrack.ownerName }}
            </button>
            <template v-else>{{ selectedTrack.ownerName }}</template>
          </p>
          <dl class="all-tracks-3d__stats">
            <div v-if="formatDate(selectedTrack)" class="all-tracks-3d__stat">
              <dt>Дата</dt>
              <dd>{{ formatDate(selectedTrack) }}</dd>
            </div>
            <div class="all-tracks-3d__stat">
              <dt>Длина</dt>
              <dd>{{ formatDistance(selectedTrack.distanceKm) }}</dd>
            </div>
            <div class="all-tracks-3d__stat">
              <dt>Набор</dt>
              <dd>{{ formatAscent(selectedTrack.ascentM) }}</dd>
            </div>
            <div
              v-if="
                selectedTrack.difficultyLevel ||
                selectedTrack.difficultyStatus === 'error' ||
                selectedTrack.difficultyStatus === null ||
                selectedTrack.difficultyStatus === undefined
              "
              class="all-tracks-3d__stat"
            >
              <dt>Сложность</dt>
              <dd><DifficultyBadge :track="selectedTrack" /></dd>
            </div>
            <!-- Калорий нет без веса в профиле: строку тогда не показываем -->
            <div v-if="selectedKcal" class="all-tracks-3d__stat">
              <dt>Калории</dt>
              <dd :title="KCAL_HINT">{{ selectedKcal }}</dd>
            </div>
          </dl>

          <TrackParticipants
            :track="selectedTrack"
            @changed="onParticipationChanged"
            @open-owner="openOwnerTracks"
          >
            <!-- «Пролёт» в одном ряду с кнопками участия -->
            <template #actions>
              <button
                type="button"
                class="all-tracks-3d__button all-tracks-3d__button--compact"
                :disabled="isPreparingFlight"
                @click="toggleFlight"
              >
                {{ isFlying ? 'Стоп' : 'Пролёт' }}
              </button>
            </template>
          </TrackParticipants>
        </section>
      </div>

      <!-- Список треков: сбоку на широком экране, снизу и свёрнутым на мобильных -->
      <section
        class="all-tracks-3d__panel"
        :class="{ 'all-tracks-3d__panel--open': isPanelOpen }"
        aria-label="Список треков"
      >
        <button
          type="button"
          class="all-tracks-3d__panel-toggle"
          :class="{ 'all-tracks-3d__panel-toggle--active': isPanelOpen }"
          :aria-expanded="isPanelOpen"
          title="Список треков"
          @click="togglePanel"
        >
          <span class="all-tracks-3d__panel-toggle-title">Треки</span>
          <span class="all-tracks-3d__panel-toggle-count">{{ tracks.length }}</span>
        </button>

        <!-- Тот же блок списка, что и на обычной карте (components/TrackList.vue):
             группы по годам, поиск, маленький карандаш у имени, кнопки страницы
             трека и скачивания — всё как в режимах «Треки» и «Heatmap» -->
        <TrackList
          class="all-tracks-3d__panel-list"
          :title="panelTitle"
          :show-owners="true"
          :groups="trackGroups"
          :show-group-titles="showGroupTitles"
          :active-id="selectedId"
          :renameable="canEditTracks"
          :renaming-id="renamingId"
          :downloadable="true"
          :empty-text="emptyListText"
          closable
          @close="closeMobileSheet('tracks')"
          @select="onListedTrackClick"
          @rename="onRenameTrack"
          @download="onDownloadTrack"
          @open-owner="openOwnerTracks"
        >
          <!-- Поиск по названию: поле на виду всегда -->
          <template #top>
            <input
              v-model="search"
              class="all-tracks-3d__search"
              type="search"
              placeholder="Поиск по названию (все пользователи)"
              aria-label="Поиск по названию трека"
            >
            <TrackFilters
              v-model:levels="difficultyFilter"
              v-model:sort="listSort"
            />
          </template>

          <!-- Калорий нет ни у одной строки: без веса в профиле их не посчитать -->
          <template #footer>
            <!-- Сводка по трекам списка: километры, набор высоты и калории,
                 а в раскрывающемся блоке — те же числа по годам -->
            <TrackStats :tracks="visibleTracks" />
            <p v-if="!weightKg" class="all-tracks-3d__kcal-hint">
              Калории не считаются —
              <NuxtLink class="all-tracks-3d__link" to="/settings/profile">
                Укажите вес в профиле
              </NuxtLink>
            </p>
          </template>
        </TrackList>
      </section>
    </div>

    <!-- Снимок на весь экран: открывается кликом по фото в превью. Стрелки листают
         ту же ленту (снимки одного трека), что и стрелки в превью на карте.
         Комментарии — прямо в этой модалке, справа от фото; на узком экране снизу -->
    <Teleport to="body">
      <div
        v-if="lightbox.photo"
        class="all-tracks-3d__lightbox"
        role="dialog"
        aria-modal="true"
        aria-label="Фото на весь экран"
        @click.self="closeLightbox"
      >
        <button
          ref="lightboxCloseEl"
          type="button"
          class="all-tracks-3d__lightbox-close"
          aria-label="Закрыть фото"
          @click="closeLightbox"
        >
          ×
        </button>

        <button
          v-if="lightbox.prev"
          type="button"
          class="all-tracks-3d__lightbox-nav all-tracks-3d__lightbox-nav--prev"
          aria-label="Предыдущее фото"
          @click="stepLightbox(-1)"
        >
          <svg class="all-tracks-3d__lightbox-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M15 5l-7 7 7 7"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>

        <button
          v-if="lightbox.next"
          type="button"
          class="all-tracks-3d__lightbox-nav all-tracks-3d__lightbox-nav--next"
          aria-label="Следующее фото"
          @click="stepLightbox(1)"
        >
          <svg class="all-tracks-3d__lightbox-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M9 5l7 7-7 7"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>

        <div class="all-tracks-3d__lightbox-body" @click.self="closeLightbox">
          <div class="all-tracks-3d__lightbox-stage" @click.self="closeLightbox">
            <figure class="all-tracks-3d__lightbox-figure">
              <img
                class="all-tracks-3d__lightbox-image"
                :src="lightbox.photo.photoUrl"
                :alt="lightbox.photo.caption ? `Фото: ${lightbox.photo.caption}` : 'Фото'"
              >
              <figcaption
                v-if="lightbox.photo.caption"
                class="all-tracks-3d__lightbox-caption"
              >
                {{ lightbox.photo.caption }}
              </figcaption>
            </figure>
          </div>

          <div v-if="lightbox.photo.trackId" class="all-tracks-3d__lightbox-comments-pane">
            <CommentPanel
              embedded
              :track-id="lightbox.photo.trackId"
              target-type="photo"
              :photo-id="lightbox.photo.id"
              :photo="lightbox.photo"
            />
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Обсуждение точки на выбранном треке: та же панель, что на обычной карте -->
    <CommentPanel
      v-if="commentPanel"
      :key="commentPanelKey"
      :track-id="commentPanel.trackId"
      :target-type="commentPanel.targetType"
      :point-key="commentPanel.pointKey ?? ''"
      :lat="commentPanel.lat ?? null"
      :lon="commentPanel.lon ?? null"
      :distance-m="commentPanel.distanceM ?? null"
      @close="closeCommentPanel"
      @changed="onCommentsChanged"
    />

    <!-- Редактор трека: свои точки на Leaflet, полноэкранный слой поверх страницы —
         открывается кнопкой ручного создания. leaflet грузится
         динамически уже внутри компонента, поэтому здесь только клиент -->
    <ClientOnly>
      <TrackEditor
        v-if="editorTrack"
        :track-id="editorTrack.id"
        :track-name="editorTrack.name"
        @close="closeTrackEditor"
        @saved="onTrackEdited"
      />
    </ClientOnly>
  </div>
</template>

<style scoped>
/* Компонент занимает всё место, которое ему дали на странице: карта сверху,
   список треков сбоку (на мобильных — снизу) */
.all-tracks-3d {
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-height: 320px;
  color: var(--night);
  font-family: var(--f);
  -webkit-font-smoothing: antialiased;
}

.all-tracks-3d__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.all-tracks-3d__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

/* Свитчер фото и переключатель видов прижаты вправо одной группой */
.all-tracks-3d__toolbar-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

/* Переключатель видов — тот же компонент, что и на обычной карте */
.all-tracks-3d__modes {
  margin-left: 0;
}

.all-tracks-3d__button {
  padding: 9px 18px;
  border: 2px solid color-mix(in srgb, var(--night) 22%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.all-tracks-3d__button:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--night) 35%, transparent);
  background: color-mix(in srgb, var(--night) 7%, transparent);
}

.all-tracks-3d__button:disabled {
  cursor: progress;
  opacity: 0.55;
}

.all-tracks-3d__button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Кнопки «Выбрать GPX-файлы» и «Создать трек»: округлые, как ссылки в шапке сайта.
   Загрузка — коралловая (главное действие), создание — прозрачная с рамкой */
.all-tracks-3d__action {
  padding: 9px 18px;
  border: 2px solid color-mix(in srgb, var(--night) 22%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.all-tracks-3d__action:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--night) 35%, transparent);
  background: color-mix(in srgb, var(--night) 7%, transparent);
}

.all-tracks-3d__action:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.all-tracks-3d__action:disabled {
  cursor: progress;
  opacity: 0.55;
}

.all-tracks-3d__action--primary {
  border-color: var(--coral);
  color: var(--night);
  transition: transform 0.2s ease, background 0.2s ease;
}

.all-tracks-3d__action--primary:hover:not(:disabled) {
  border-color: var(--coral);
  background: color-mix(in srgb, var(--coral) 10%, transparent);
  transform: translateY(-2px);
}

.all-tracks-3d__action--primary:active:not(:disabled) {
  transform: translateY(0);
}

/* Поле выбора GPX скрытое: его открывает кнопка загрузки */
.all-tracks-3d__upload-input {
  display: none;
}

/* Ошибка чтения файлов и сохранения — та же плашка, что и на обычной карте */
.all-tracks-3d__upload-error {
  margin: 0;
  padding: 10px 14px;
  border-radius: var(--r);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 14px;
}

/* Кнопки карточки — компактные чипы, как «Участники» в TrackParticipants:
   та же рамка, скругление и кегль */
.all-tracks-3d__button--compact {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: 5px 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.25;
  white-space: nowrap;
}

.all-tracks-3d__button--compact:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--night) 30%, transparent);
  background: var(--surface-soft);
}

/* «Снять выделение» — квадратный крестик размером с компактную кнопку */
.all-tracks-3d__button--close {
  width: 27px;
  height: 27px;
  padding: 0;
  color: var(--stone);
}

.all-tracks-3d__button--close:hover:not(:disabled) {
  color: var(--night);
}

/* Крестик закрытия карточки — в правом верхнем углу, название не наезжает на него */
.all-tracks-3d__card-close {
  position: absolute;
  top: 10px;
  right: 10px;
}

/* Чьи треки на карте: та же подпись, что и в блоке справа на обычной карте */
.all-tracks-3d__owner {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 12px;
}

.all-tracks-3d__owner-reset {
  padding: 0;
  border: none;
  background: none;
  color: var(--night);
  font: inherit;
  font-weight: 700;
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
  cursor: pointer;
}

.all-tracks-3d__owner-reset:focus-visible {
  border-radius: 999px;
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.all-tracks-3d__body {
  display: flex;
  flex: 1 1 auto;
  gap: 8px;
  min-height: 0;
}

.all-tracks-3d__map-wrap {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  border-radius: var(--r);
  overflow: hidden;
  background: var(--topo);
  box-shadow: 0 0 0 1px var(--line-soft), var(--shadow-panel);
}

.all-tracks-3d__map {
  position: absolute;
  inset: 0;
}

/* Свитчеры «Фото» и «Вершины» поверх карты, справа сверху — как на карте трека
   (components/TrackMap.vue). Слой выше подсказок, но ниже карточки трека и
   кнопки выхода из полного экрана */
.all-tracks-3d__switches {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 8px;
}

/* Подсказки поверх карты: загрузка, ошибки и приглашение войти. Справа сверху
   стоят свитчеры фото и вершин, поэтому подсказки начинаются ниже их строки
   и не заезжают под «таблетки» */
.all-tracks-3d__hints {
  position: absolute;
  top: 56px;
  left: 50%;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  max-width: calc(100% - 96px);
  transform: translateX(-50%);
}

.all-tracks-3d__hint {
  margin: 0;
  padding: 7px 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  box-shadow: var(--shadow-floating);
  color: var(--night);
  font-size: 13px;
  text-align: center;
}

.all-tracks-3d__hint--error {
  border-color: color-mix(in srgb, var(--danger) 35%, transparent);
  background: var(--danger-soft);
  color: var(--danger);
  font-weight: 700;
}

.all-tracks-3d__all-retry {
  margin-left: 6px;
  padding: 0;
  border: none;
  background: none;
  color: var(--night);
  font: inherit;
  font-weight: 700;
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
  cursor: pointer;
}

.all-tracks-3d__all-retry:focus-visible {
  border-radius: 999px;
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.all-tracks-3d__card-owner {
  margin: -4px 0 8px;
  color: var(--stone);
  font-size: 12px;
}

/* Имя автора в карточке — ссылка на все его треки */
.all-tracks-3d__card-owner-link {
  padding: 0;
  border: none;
  background: none;
  color: var(--accent-ink);
  font: inherit;
  font-weight: 700;
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
  cursor: pointer;
}

.all-tracks-3d__card-owner-link:hover {
  color: var(--night);
}

.all-tracks-3d__card-owner-link:focus-visible {
  border-radius: 4px;
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.all-tracks-3d__link {
  color: var(--night);
  font-weight: 700;
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
  white-space: nowrap;
}

.all-tracks-3d__link:hover {
  color: var(--accent-ink);
}

.all-tracks-3d__link:focus-visible {
  border-radius: 999px;
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Пустое состояние: треков нет — подсказка вместо пустой карты */
.all-tracks-3d__empty {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  width: min(360px, calc(100% - 32px));
  padding: 20px;
  transform: translate(-50%, -50%);
  border: 1px solid var(--line);
  border-radius: var(--r);
  background: color-mix(in srgb, var(--surface) 96%, transparent);
  box-shadow: var(--shadow-floating);
  text-align: center;
}

.all-tracks-3d__empty-text {
  margin: 0;
  color: var(--stone);
  font-size: 14px;
  line-height: 1.45;
}

/* Карточка выбранного трека: поверх карты, слева снизу */
.all-tracks-3d__card {
  position: absolute;
  bottom: 12px;
  left: 12px;
  z-index: 3;
  box-sizing: border-box;
  width: min(400px, calc(100% - 24px));
  padding: 16px 18px;
  border: 1px solid var(--line);
  border-radius: var(--r);
  background: color-mix(in srgb, var(--surface) 96%, transparent);
  box-shadow: var(--shadow-floating);
  backdrop-filter: blur(8px);
}

.all-tracks-3d__card-title {
  margin: 0 0 10px;
  padding-right: 34px;
  overflow: hidden;
  color: var(--night);
  font-size: 16px;
  font-weight: 800;
  letter-spacing: -0.02em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.all-tracks-3d__card-title-link {
  color: inherit;
  text-decoration: none;
}

.all-tracks-3d__card-title-link:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.all-tracks-3d__card-title-link:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
  border-radius: 4px;
}

.all-tracks-3d__stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 12px;
  margin: 6px 0 12px;
}

.all-tracks-3d__stat dt {
  color: var(--stone);
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.all-tracks-3d__stat dd {
  margin: 0;
  color: var(--night);
  font-size: 13px;
  font-weight: 700;
}

/* Список треков: сбоку на широком экране. Сам блок — общий с обычной картой
   (components/TrackList.vue), здесь только место в раскладке и кнопка-переключатель
   на мобильных. gap тот же, что у track-map__list-shell: на телефоне между кнопкой
   и раскрытым списком такой же отступ, как на обычной карте */
.all-tracks-3d__panel {
  display: flex;
  flex: 0 0 370px;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  min-height: 0;
}

.all-tracks-3d__panel-list {
  flex: 1 1 auto;
  min-height: 0;
}

/* Кнопка вместо списка: на широком экране она не нужна — список всегда открыт.
   Вид тот же, что у свёрнутого блока пользователей (components/UsersPanel.vue,
   users-panel--collapsed) и у кнопки списка на обычной карте
   (track-map__list-toggle в components/TrackMap.vue): светлая панель с рамкой,
   подпись капсом и счётчик отдельной «пилюлей» */
.all-tracks-3d__panel-toggle {
  display: none;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: var(--r);
  background: var(--surface-soft);
  color: var(--stone);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.all-tracks-3d__panel-toggle:hover {
  background: var(--surface);
  color: var(--night);
}

.all-tracks-3d__panel-toggle:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.all-tracks-3d__panel-toggle-title {
  min-width: 0;
  overflow: hidden;
  color: inherit;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.all-tracks-3d__panel-toggle-count {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--lime);
  color: var(--night);
  font-size: 11px;
  font-weight: 700;
}

.all-tracks-3d__search {
  box-sizing: border-box;
  padding: 9px 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  font-size: 13px;
}

.all-tracks-3d__search:focus-visible {
  border-color: var(--night);
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Подсказка под списком: калории не считаются без веса в профиле */
.all-tracks-3d__kcal-hint {
  margin: 0;
  color: var(--stone);
  font-size: 12px;
  line-height: 1.4;
}

/* Подписи треков на карте создаются в JS: без :global scoped-стили до них не достанут.
   Это кнопки: клик по названию выделяет трек, как клик по линии */
:global(.all-tracks-3d__label) {
  padding: 3px 9px;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  box-shadow: 0 2px 6px color-mix(in srgb, var(--night) 20%, transparent);
  color: var(--night);
  font-family: var(--f);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}

:global(.all-tracks-3d__label--active) {
  background: var(--coral);
  color: var(--night);
}

/* Вершина на 3D-карте: коралловая точка и подпись над ней. Подпись меньше
   названия трека и не кликабельна — только поясняет точку (создаётся в JS) */
:global(.all-tracks-3d__summit) {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  pointer-events: none;
  white-space: nowrap;
}

:global(.all-tracks-3d__summit-label) {
  max-width: 140px;
  padding: 3px 8px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--night) 68%, transparent);
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, var(--surface) 22%, transparent),
    0 2px 8px color-mix(in srgb, var(--night) 30%, transparent);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  color: var(--surface);
  font-family: var(--f);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
  line-height: 1.3;
  text-overflow: ellipsis;
}

:global(.all-tracks-3d__summit-dot) {
  width: 9px;
  height: 9px;
  border: 1.5px solid #fff;
  border-radius: 50%;
  background: #ff6858;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.4);
}

/* Маркер фото — круглая миниатюра над рельефом (создаётся в JS) */
:global(.all-tracks-3d__photo-marker) {
  display: block;
  width: 48px;
  height: 48px;
  padding: 0;
  overflow: hidden;
  border: 2px solid #f8fafc;
  border-radius: 50%;
  background: #e2e8f0;
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.4);
  cursor: pointer;
  transition: transform 0.15s ease;
}

:global(.all-tracks-3d__photo-marker:hover) {
  transform: scale(1.08);
}

:global(.all-tracks-3d__photo-marker img) {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* Метка группы — другого цвета, чем фото, с числом снимков */
:global(.all-tracks-3d__photo-group) {
  padding: 4px 10px;
  border: none;
  border-radius: 999px;
  background: #5f3dc4;
  box-shadow: 0 4px 12px rgba(46, 16, 101, 0.4);
  color: #f8fafc;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}

/* Попап фото: превью, подпись, ссылка и список фото группы */
:global(.all-tracks-3d__photo-popup) {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

/* Карточка превью: вокруг снимка 5 px, а ободок — полупрозрачное стекло */
:global(.all-tracks-3d__photo-popup-card .maplibregl-popup-content) {
  padding: 5px;
  border: 1px solid rgba(255, 255, 255, 0.6);
  border-radius: 12px;
  background: rgba(248, 250, 252, 0.25);
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.3);
  backdrop-filter: blur(8px);
}

/* Носик попапа — того же стеклянного цвета, что и ободок (сторона зависит от якоря) */
:global(.all-tracks-3d__photo-popup-card.maplibregl-popup-anchor-top .maplibregl-popup-tip),
:global(.all-tracks-3d__photo-popup-card.maplibregl-popup-anchor-top-left .maplibregl-popup-tip),
:global(.all-tracks-3d__photo-popup-card.maplibregl-popup-anchor-top-right .maplibregl-popup-tip) {
  border-bottom-color: rgba(248, 250, 252, 0.8);
}

:global(.all-tracks-3d__photo-popup-card.maplibregl-popup-anchor-bottom .maplibregl-popup-tip),
:global(.all-tracks-3d__photo-popup-card.maplibregl-popup-anchor-bottom-left .maplibregl-popup-tip),
:global(.all-tracks-3d__photo-popup-card.maplibregl-popup-anchor-bottom-right .maplibregl-popup-tip) {
  border-top-color: rgba(248, 250, 252, 0.8);
}

:global(.all-tracks-3d__photo-popup-card.maplibregl-popup-anchor-left .maplibregl-popup-tip) {
  border-right-color: rgba(248, 250, 252, 0.8);
}

:global(.all-tracks-3d__photo-popup-card.maplibregl-popup-anchor-right .maplibregl-popup-tip) {
  border-left-color: rgba(248, 250, 252, 0.8);
}

/* Кадр превью: стрелки стоят за пределами карточки, поэтому кадр — точка отсчёта */
:global(.all-tracks-3d__photo-popup-figure) {
  position: relative;
  line-height: 0;
}

/* Стрелка листания: тёмное стекло, полупрозрачное, но заметное на любом кадре */
:global(.all-tracks-3d__photo-popup-nav) {
  position: absolute;
  top: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  transform: translateY(-50%);
  border: 1px solid rgba(255, 255, 255, 0.6);
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.68);
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.4);
  color: #f8fafc;
  opacity: 0.9;
  cursor: pointer;
  backdrop-filter: blur(4px);
  transition: opacity 0.15s ease, background 0.15s ease;
}

/* Стрелки снаружи карточки: слева и справа от снимка, с зазором 8 px */
:global(.all-tracks-3d__photo-popup-nav--prev) {
  right: calc(100% + 8px);
}

:global(.all-tracks-3d__photo-popup-nav--next) {
  left: calc(100% + 8px);
}

:global(.all-tracks-3d__photo-popup-nav:hover) {
  background: rgba(15, 23, 42, 0.78);
  opacity: 1;
}

:global(.all-tracks-3d__photo-popup-nav:focus-visible) {
  outline: 2px solid #1c7ed6;
  outline-offset: 1px;
}

/* На тач-экранах стрелка крупнее: в 28 px палец не попадает */
@media (pointer: coarse) {
  :global(.all-tracks-3d__photo-popup-nav) {
    width: 34px;
    height: 34px;
  }
}

:global(.all-tracks-3d__photo-popup-image) {
  display: block;
  width: 100%;
  max-height: 180px;
  border-radius: 8px;
  object-fit: cover;
  cursor: zoom-in;
}

/* Снимок в превью — кнопка «на весь экран»: обводка нужна для клавиатуры */
:global(.all-tracks-3d__photo-popup-image:focus-visible) {
  outline: 2px solid #1c7ed6;
  outline-offset: 2px;
}

:global(.all-tracks-3d__photo-popup-caption) {
  margin: 0;
  color: #1e293b;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}

/* Маркер точки с комментариями: коралловое облачко с числом, как на обычной карте */
:global(.all-tracks-3d__comment-marker) {
  position: relative;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--coral);
  box-shadow: var(--shadow-floating);
  color: var(--night);
  font-family: var(--f);
  font-size: 11px;
  font-weight: 800;
  line-height: 1;
  cursor: pointer;
  transition: transform 0.12s ease, background 0.12s ease;
}

:global(.all-tracks-3d__comment-marker::after) {
  position: absolute;
  bottom: -5px;
  left: 50%;
  width: 8px;
  height: 8px;
  background: var(--coral);
  border-right: 2px solid var(--surface);
  border-bottom: 2px solid var(--surface);
  content: '';
  transform: translateX(-50%) rotate(45deg);
}

:global(.all-tracks-3d__comment-marker:hover) {
  background: var(--lime);
  transform: scale(1.08);
}

:global(.all-tracks-3d__comment-marker:hover::after) {
  background: var(--lime);
}

:global(.all-tracks-3d__comment-marker:focus-visible) {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* Подсказка на линии «Комментировать это место»: стеклянная карточка */
:global(.all-tracks-3d__line-comment-card .maplibregl-popup-content) {
  padding: 5px;
  border: 1px solid rgba(255, 255, 255, 0.6);
  border-radius: 12px;
  background: rgba(248, 250, 252, 0.55);
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.3);
  backdrop-filter: blur(8px);
}

:global(.all-tracks-3d__line-comment-card.maplibregl-popup-anchor-top .maplibregl-popup-tip),
:global(.all-tracks-3d__line-comment-card.maplibregl-popup-anchor-top-left .maplibregl-popup-tip),
:global(.all-tracks-3d__line-comment-card.maplibregl-popup-anchor-top-right .maplibregl-popup-tip) {
  border-bottom-color: rgba(248, 250, 252, 0.8);
}

:global(.all-tracks-3d__line-comment-card.maplibregl-popup-anchor-bottom .maplibregl-popup-tip),
:global(.all-tracks-3d__line-comment-card.maplibregl-popup-anchor-bottom-left .maplibregl-popup-tip),
:global(.all-tracks-3d__line-comment-card.maplibregl-popup-anchor-bottom-right .maplibregl-popup-tip) {
  border-top-color: rgba(248, 250, 252, 0.8);
}

:global(.all-tracks-3d__line-comment-card.maplibregl-popup-anchor-left .maplibregl-popup-tip) {
  border-right-color: rgba(248, 250, 252, 0.8);
}

:global(.all-tracks-3d__line-comment-card.maplibregl-popup-anchor-right .maplibregl-popup-tip) {
  border-left-color: rgba(248, 250, 252, 0.8);
}

:global(.all-tracks-3d__line-comment) {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-width: 220px;
  padding: 4px 6px;
  font-family: var(--f);
}

:global(.all-tracks-3d__line-comment-hint) {
  margin: 0;
  color: var(--night);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.35;
}

:global(.all-tracks-3d__line-comment-button) {
  padding: 5px 10px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.2;
  cursor: pointer;
}

:global(.all-tracks-3d__line-comment-button:hover) {
  filter: brightness(1.07);
}

:global(.all-tracks-3d__line-comment-button:focus-visible) {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

:global(.all-tracks-3d__photo-popup-list) {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
}

:global(.all-tracks-3d__photo-popup-list img) {
  display: block;
  width: 100%;
  height: 54px;
  border-radius: 6px;
  object-fit: cover;
}

/* Подсказка под курсором: тёмная плашка MapLibre с названием и датой */
:global(.all-tracks-3d__tooltip .maplibregl-popup-content) {
  padding: 5;
  border-radius: 11px;
  background: rgba(15, 23, 42, 0.92);
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.28);
  color: #f8fafc;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 12px;
}

:global(.all-tracks-3d__tooltip .maplibregl-popup-tip) {
  border-top-color: rgba(15, 23, 42, 0.92);
  border-bottom-color: rgba(15, 23, 42, 0.92);
}

@media (max-width: 860px) {
  /* На узких экранах список уходит под карту и сворачивается в кнопку со счётчиком */
  .all-tracks-3d {
    /* Высота — по содержимому: страница прокручивается целиком (см. pages/index.vue) */
    height: auto;
    min-height: 0;
  }

  .all-tracks-3d__body {
    flex: 0 0 auto;
    flex-direction: column;
  }

  /* Сама 3D-карта занимает большую часть экрана, список треков — под ней */
  .all-tracks-3d__map-wrap {
    flex: 0 0 auto;
    height: 60vh;
    min-height: 280px;
  }

  /* На телефоне обёртка не занимает места в колонке: кнопка списка встаёт в общую
     нижнюю строку с кнопкой «Пользователи» (UsersPanel), а раскрытый список
     всплывает шторкой над этой строкой */
  .all-tracks-3d__panel {
    display: contents;
  }

  /* Кнопка «Треки» в нижней строке: левая половина экрана. Высота и отступ снизу
     те же, что у кнопки «Пользователи», и приходят из переменных страницы карты */
  .all-tracks-3d__panel-toggle {
    position: fixed;
    left: 8px;
    bottom: var(--map-dock-bottom, calc(8px + env(safe-area-inset-bottom, 0px)));
    z-index: 1001;
    display: flex;
    justify-content: center;
    box-sizing: border-box;
    width: calc(50% - 12px);
    height: var(--map-dock-height, 46px);
    padding: 0 12px;
    border-radius: var(--r);
    background: var(--surface-soft);
    box-shadow: var(--shadow-floating);
    text-align: center;
    transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
  }

  .all-tracks-3d__panel-toggle--active,
  .all-tracks-3d__panel-toggle--active:hover {
    border-color: var(--lime);
    background: var(--lime);
    color: var(--night);
  }

  .all-tracks-3d__panel-toggle--active .all-tracks-3d__panel-toggle-count {
    background: var(--surface);
  }

  /* Раскрытый список — шторка снизу над строкой кнопок: высота по содержимому,
     но не выше 70% экрана, длинный список листается внутри */
  .all-tracks-3d__panel-list {
    position: fixed;
    left: 8px;
    right: 8px;
    bottom: var(--map-sheet-bottom, calc(62px + env(safe-area-inset-bottom, 0px)));
    z-index: 1000;
    flex: 0 0 auto;
    height: auto;
    min-height: 0;
    max-height: min(70dvh, 560px);
    animation: all-tracks-3d-sheet-in 0.18s ease-out;
  }

  /* Список свёрнут: остаётся только кнопка со счётчиком треков */
  .all-tracks-3d__panel .all-tracks-3d__panel-list {
    display: none;
  }

  .all-tracks-3d__panel--open .all-tracks-3d__panel-list {
    display: flex;
  }

  @keyframes all-tracks-3d-sheet-in {
    from {
      opacity: 0;
      transform: translateY(16px);
    }

    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .all-tracks-3d__card {
    width: calc(100% - 24px);
  }
}

@media (max-width: 600px) {
  .all-tracks-3d__hints {
    max-width: calc(100% - 24px);
  }

  .all-tracks-3d__hint {
    border-radius: 12px;
  }

  /* На узком экране все кнопки карточки в одну строку не помещаются — переносим */
  .all-tracks-3d__card :deep(.participants__row) {
    flex-wrap: wrap;
  }
}

/* --- Снимок на весь экран -------------------------------------------------
   Тёмный фон во весь экран, снимок по центру, стрелки по краям, крестик справа
   сверху. Кнопки — то же тёмное стекло, что и стрелки в превью на карте */
.all-tracks-3d__lightbox {
  --lightbox-max-h: min(calc(100dvh - 104px), 820px);
  position: fixed;
  inset: 0;
  z-index: 2600;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  /* Место под крестик и стрелки: снимок не упирается в них */
  padding: 64px 72px 40px;
  background: rgba(2, 6, 23, 0.92);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

/* Снимок со стрелками слева, комментарии справа: одна модалка, без второй.
   Высоту задаёт фото с подписью, панель комментариев тянется на ту же высоту */
.all-tracks-3d__lightbox-body {
  display: flex;
  align-items: stretch;
  justify-content: center;
  gap: 0;
  width: fit-content;
  max-width: min(1280px, 100%);
  max-height: var(--lightbox-max-h);
  min-height: 0;
}

.all-tracks-3d__lightbox-stage {
  position: relative;
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 0;
  padding: 0;
}

.all-tracks-3d__lightbox-figure {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  width: fit-content;
  max-width: 100%;
  max-height: var(--lightbox-max-h);
  margin: 0;
  min-height: 0;
}

.all-tracks-3d__lightbox-image {
  display: block;
  flex: 0 1 auto;
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: calc(var(--lightbox-max-h) - 34px);
  min-height: 0;
  margin: 0;
  border-radius: 10px 0 0 10px;
  object-fit: contain;
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.5);
}

.all-tracks-3d__lightbox-caption {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  gap: 4px 12px;
  width: 0;
  min-width: 100%;
  margin: 0;
  color: #e2e8f0;
  font-size: 14px;
  line-height: 1.4;
  text-align: center;
}

.all-tracks-3d__lightbox-comments-pane {
  position: relative;
  display: flex;
  flex: 0 0 min(360px, 34vw);
  align-self: stretch;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-radius: 0 14px 14px 0;
}

/* Панель внутри абсолютная: она не увеличивает высоту модалки, а ровно
   заполняет высоту фото с подписью */
.all-tracks-3d__lightbox-comments-pane :deep(.comment-panel-overlay) {
  position: absolute;
  inset: 0;
  z-index: auto;
}

.all-tracks-3d__lightbox-nav,
.all-tracks-3d__lightbox-close {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.6);
  color: #f8fafc;
  font: inherit;
  cursor: pointer;
  backdrop-filter: blur(4px);
  transition: background 0.15s ease;
}

.all-tracks-3d__lightbox-nav {
  top: 50%;
  width: 48px;
  height: 48px;
  transform: translateY(-50%);
}

.all-tracks-3d__lightbox-nav--prev {
  left: 12px;
}

.all-tracks-3d__lightbox-nav--next {
  right: 12px;
}

.all-tracks-3d__lightbox-close {
  top: 16px;
  right: 16px;
  width: 40px;
  height: 40px;
  font-size: 24px;
  line-height: 1;
}

.all-tracks-3d__lightbox-icon {
  display: block;
  width: 24px;
  height: 24px;
}

.all-tracks-3d__lightbox-nav:hover,
.all-tracks-3d__lightbox-close:hover {
  background: rgba(15, 23, 42, 0.9);
}

.all-tracks-3d__lightbox-nav:focus-visible,
.all-tracks-3d__lightbox-close:focus-visible {
  outline: 2px solid #93c5fd;
  outline-offset: 2px;
}

/* На узком экране фото сверху, комментарии снизу, стрелки меньше и жмутся к краям */
@media (max-width: 860px) {
  .all-tracks-3d__lightbox {
    align-items: stretch;
    padding: 56px 8px 12px;
  }

  .all-tracks-3d__lightbox-body {
    flex-direction: column;
    align-items: center;
    gap: 0;
    width: 100%;
    height: calc(100dvh - 68px);
    max-height: none;
  }

  .all-tracks-3d__lightbox-stage {
    flex: 1 1 0;
    width: 100%;
    max-width: 100%;
  }

  .all-tracks-3d__lightbox-figure {
    height: 100%;
    max-height: 100%;
    justify-content: flex-end;
    gap: 6px;
  }

  .all-tracks-3d__lightbox-image {
    max-height: calc(100% - 26px);
    border-radius: 10px 10px 0 0;
  }

  .all-tracks-3d__lightbox-comments-pane {
    flex: 1 1 0;
    align-self: stretch;
    width: 100%;
    border-radius: 14px 14px 0 0;
  }

  /* На узком экране стрелки уходят в верхнюю полосу, вне блоков фото и комментариев */
  .all-tracks-3d__lightbox-nav {
    top: 8px;
    width: 40px;
    height: 40px;
    transform: none;
  }

  .all-tracks-3d__lightbox-nav--prev {
    left: 12px;
  }

  .all-tracks-3d__lightbox-nav--next {
    right: 64px;
  }
}

/* --- Полный экран ----------------------------------------------------------
   Кнопка в тулбаре растягивает 3D-обзор на всё окно: остаётся только карта —
   без тулбара, списка треков и отступов, выход — кнопка на самой карте и Escape.
   Это position: fixed, а не Fullscreen API: разрешений браузер не спрашивает, и на
   телефонах, где полный экран для элементов недоступен, работает так же.
   z-index ниже модалки фото (2600) и редактора трека (2000) */
.all-tracks-3d--fullscreen {
  position: fixed;
  inset: 0;
  z-index: 1500;
  height: auto;
  min-height: 0;
  padding: 0;
  background: var(--paper);
}

/* В полном экране нет ни строки кнопок (загрузка, виды, полный экран), ни списка
   треков, ни пустого состояния: карта занимает всё место, а вернуть их можно
   выходом из режима */
.all-tracks-3d--fullscreen .all-tracks-3d__toolbar,
.all-tracks-3d--fullscreen .all-tracks-3d__panel,
.all-tracks-3d--fullscreen .all-tracks-3d__empty {
  display: none;
}

/* Свитчеры фото и вершин в полном экране прячем вместе с остальными элементами
   над картой — как на карте трека (components/TrackMap.vue): маркеры снимков и
   подписи вершин на самой карте остаются */
.all-tracks-3d--fullscreen .all-tracks-3d__switches {
  display: none;
}

/* Свитчеров в полном экране нет — подсказки возвращаются к верхнему краю */
.all-tracks-3d--fullscreen .all-tracks-3d__hints {
  top: 12px;
}

/* На узких экранах карта иначе остаётся фиксированной высоты (60vh) и список
   под ней, поэтому здесь и тело, и карта тянутся на всю доступную высоту */
.all-tracks-3d--fullscreen .all-tracks-3d__body {
  flex: 1 1 auto;
  min-height: 0;
}

/* Карта во весь экран — без отступов и скруглений: это уже не карточка в
   раскладке, а сам экран */
.all-tracks-3d--fullscreen .all-tracks-3d__map-wrap {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  border-radius: 0;
}

/* Кнопка-иконка в тулбаре: та же светлая кнопка, что и остальные в строке,
   только квадратная — подпись у неё в title и aria-label */
.all-tracks-3d__icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 2px solid color-mix(in srgb, var(--night) 22%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.all-tracks-3d__icon-button:hover {
  border-color: color-mix(in srgb, var(--night) 35%, transparent);
  background: color-mix(in srgb, var(--night) 7%, transparent);
}

.all-tracks-3d__icon-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.all-tracks-3d__icon {
  display: block;
  width: 18px;
  height: 18px;
}

/* Выход из полного экрана — на самой карте, справа сверху. Светлая «пилюля»
   с подписью: заметна на любом рельефе и не спорит с карточкой трека слева */
.all-tracks-3d__fs-exit {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 4;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  gap: 6px;
  padding: 8px 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 96%, transparent);
  box-shadow: var(--shadow-floating);
  color: var(--night);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease;
}

.all-tracks-3d__fs-exit:hover {
  background: var(--surface);
}

.all-tracks-3d__fs-exit:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Кнопки MapLibre («+/−» и рельеф) стоят в том же правом верхнем углу карты, что и
   свитчеры фото и вершин: в обычном виде опускаем их ниже «таблеток», иначе те их
   накрывают. Классы MapLibre живут вне scoped-стилей, поэтому селектор целиком
   в :global */
:global(.all-tracks-3d:not(.all-tracks-3d--fullscreen) .maplibregl-ctrl-top-right) {
  top: 44px;
}

/* В полном экране свитчеров нет, а в том же углу — кнопка выхода: опускаем кнопки
   MapLibre ниже неё, иначе она их накрывает */
:global(.all-tracks-3d--fullscreen .maplibregl-ctrl-top-right) {
  top: 46px;
}

/* На узких экранах остаётся только иконка: подсказки сверху стоят по центру,
   и место под кнопку сохраняется свободным */
@media (max-width: 860px) {
  .all-tracks-3d__fs-exit-label {
    display: none;
  }

  .all-tracks-3d__fs-exit {
    width: 36px;
    height: 36px;
    padding: 0;
  }

  /* Подсказки не должны заезжать под кнопку выхода: справа оставляем её место */
  .all-tracks-3d--fullscreen .all-tracks-3d__hints {
    max-width: calc(100% - 96px);
  }
}
</style>
