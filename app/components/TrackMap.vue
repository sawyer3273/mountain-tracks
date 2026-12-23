<script setup>
import { naismithMinutes } from '#shared/utils/trackCalories'
import {
  formatTrackDate,
  groupTracksByYear,
  sortTracksByDate
} from '#shared/utils/trackDate'
import {
  COMMENT_POINT_SNAP_M,
  COMMENT_TARGET_POINT,
  commentPointKey,
  nearestCommentPoint,
  nearestTrackPoint
} from '#shared/utils/comments'
import {
  ALL_TRACKS_MIN_ZOOM,
  bboxFromLeafletBounds,
  trackLabelText
} from '#shared/utils/trackView'
import { applyTrackListFilters } from '#shared/utils/trackDifficulty'
import { mapTrackLineStyles } from '#shared/utils/mapTrackStyle'
import { summitLatLngPoints } from '#shared/utils/summits'
import { KCAL_HINT, useTrackKcal } from '~/composables/useTrackKcal'
import { useAllTracksMode } from '~/composables/useAllTracksMode'
import { useMapHandoff } from '~/composables/useMapHandoff'
import { useTrackListFilters } from '~/composables/useTrackListFilters'
import { useTrackUpload } from '~/composables/useTrackUpload'
import { useTracksInView } from '~/composables/useTracksInView'
import { buildHeatPoints } from '~/utils/heatPoints'
import {
  photoMarkerIcon as buildPhotoMarkerIcon,
  photoPopupContent as buildPhotoPopupContent
} from '~/utils/mapPhotoMarkers'
import { photoSequence } from '~/utils/photoSequence'
import { VIEW_3D_TRACKS, VIEW_HEAT, VIEW_TRACKS } from '~/utils/mapViews'
import {
  fetchTrackSegments,
  isUnauthorized,
  searchAllTracks,
  toMessage
} from '~/utils/trackApi'
// CSS Leaflet подключаем статически — это безопасно и для SSR (обрабатывается сборщиком)
import 'leaflet/dist/leaflet.css'

// Эльбрус (западная вершина)
const ELBRUS_CENTER = [43.3499, 42.4453]
// Стартовый масштаб — минимальный, на котором «Все треки» уже запрашивают область:
// иначе обзор по умолчанию открывался бы с подсказкой «Приблизьте карту»
const DEFAULT_ZOOM = ALL_TRACKS_MIN_ZOOM

const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

// Цвета и ширина линий задаются в настройках профиля (shared/utils/mapTrackStyle.js):
// у выбранного трека своя линия, остальные тоньше и другого цвета. Линии лежат в
// одном SVG-слое, поэтому выбранный трек добавляем на карту последним
const FIT_PADDING = [24, 24]
// Точка на линии трека под курсором графика высоты: цвет обводки — как у линии трека
const PROFILE_POINT_STYLE = {
  radius: 7,
  weight: 3,
  fillColor: '#ffffff',
  fillOpacity: 1
}
// Параметры теплового слоя leaflet.heat
const HEAT_OPTIONS = { radius: 8, blur: 10, minOpacity: 0.4 }
// Открытый трек хранится в адресе страницы: /map?track=<id> — свои треки, чужой трек
// открывается ссылкой /map?user=<id>&track=<id> (см. блок «Адрес страницы» ниже)
const ROUTE_TRACK_KEY = 'track'
const ROUTE_USER_KEY = 'user'
// Фото из публичного профиля: /map?user=<username>&track=<id>&photo=<id>
const ROUTE_PHOTO_KEY = 'photo'

// Подписи треков: постоянный tooltip с названием в середине линии. На мелком масштабе
// они наезжают друг на друга, поэтому показываем их только при zoom >= LABELS_MIN_ZOOM —
// кроме активного трека: его название видно всегда
const LABELS_MIN_ZOOM = 11
const LABELS_HIDDEN_CLASS = 'labels-hidden'
const LABEL_CLASS = 'track-label'
const LABEL_ACTIVE_CLASS = 'track-label--active'
// interactive: подпись — ещё один способ открыть трек: клик по названию на карте
// выбирает трек так же, как клик по его линии или строке списка
const LABEL_OPTIONS = { permanent: true, interactive: true, direction: 'top', offset: [0, -10] }
// Название трека приходит от пользователя: в tooltip оно попадает только текстом
const LABEL_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

// Вершины рядом с треками: коралловая точка и постоянная подпись с названием.
// Подпись меньше названия трека и не кликабельна (стили — map-summits.css);
// от масштаба она не зависит: вершин мало, название нужно видеть сразу
const SUMMIT_COLOR = '#ff6858'
const SUMMIT_CLASS = 'summit-label'
const SUMMIT_OPTIONS = {
  permanent: true,
  interactive: false,
  direction: 'top',
  offset: [0, -8]
}

const {
  tracks,
  selectedId,
  selectedTrack,
  errorMessage: tracksError,
  authRequired,
  isLoadingList,
  isUploading,
  legacyTracks,
  isMigrating,
  uploadTracks,
  renameTrack,
  downloadTrack,
  selectTrack,
  applyTrackEdit,
  addTrack,
  addTracks,
  loadTracks,
  migrateLegacyTracks
} = useTracks()
const { pushToast } = useToast()

// Треки пользователя, выбранного в блоке справа от карты. Пока показан другой человек,
// свои треки на карте не рисуются — иначе линии и тепловая карта смешиваются
const {
  users,
  activeTracks,
  activeUser,
  activeUserId,
  isOtherUserActive,
  currentUserId,
  loadUsers,
  showUserTracks,
  clearActiveUser,
  suspendActiveUser,
  takeRememberedUserId
} = useUsers()

// Режим «Все треки»: треки всех пользователей в видимой области карты. Запросы
// идут по bbox с уровнем детализации по масштабу, кэшем и отменой устаревших ответов
const {
  allTracksMode: isAllTracksMode,
  setAllTracksMode
} = useAllTracksMode()
// Место на карте для 3D-обзора: в 3D он открывается там же, где смотрели 2D
const { setMapHandoff } = useMapHandoff()
const {
  tracks: allViewTracks,
  photos: allViewPhotos,
  total: allTracksTotal,
  truncated: allTracksTruncated,
  isLoading: isAllTracksLoading,
  errorMessage: allTracksError,
  zoomTooLow: isAllZoomTooLow,
  minZoom: allTracksMinZoom,
  activate: activateAllTracks,
  deactivate: deactivateAllTracks,
  schedule: scheduleAllTracks,
  retry: retryAllTracks
} = useTracksInView()
// Открытый трек в режиме всех треков: чужой, только для просмотра
const allTrackId = ref(null)
const allSelectedTrack = computed(
  () => allViewTracks.value.find((track) => track.id === allTrackId.value) ?? null
)
// Линия из bbox-ответа приходит без высоты, поэтому для графика высоты точки
// выбранного трека догружаем по требованию — как у чужих треков из списка.
// Кэш небольшой: в обзоре открывают один трек за раз
const ALL_SEGMENTS_CACHE_LIMIT = 20
const allSegmentsCache = new Map()
const allSelectedSegments = ref([])
let allSegmentsRequestId = 0
// Ключ выбранного трека: один и тот же трек при обновлении списка не должен
// заново тянуть точки
const allSelectedKey = computed(() => {
  const track = allSelectedTrack.value

  return track?.id ? `${track.ownerId ?? ''}:${track.id}` : ''
})
// Строка состояния обзора всех треков: загрузка, ошибка, мелкий масштаб или
// показаны не все найденные в области. Если числа совпали, панель не выводим
const allStatusVisible = computed(
  () =>
    isAllTracksMode.value &&
    (isAllTracksLoading.value ||
      Boolean(allTracksError.value) ||
      isAllZoomTooLow.value ||
      allViewTracks.value.length !== allTracksTotal.value)
)
let allHoverTooltip = null

// Вес из профиля: без него калории не показываем, а вместо них предлагаем его указать.
// Заодно цвета и ширина линий треков — их пользователь меняет в настройках профиля
const { weightKg, mapStyle } = useProfile()
const lineStyles = computed(() => mapTrackLineStyles(mapStyle.value))

// Фотографии: на карте — снимки всех треков того, чьи треки открыты (свои или
// выбранного человека), под статистикой — фото открытого своего трека.
// Данные общие с страницей «Фото» — загружаются один раз
const {
  loadPhotos,
  activeGroups,
  placedActivePhotos,
  photosOfActiveTrack,
  photosOfActiveGroup
} = usePhotos()

// Комментарии: сводка по трекам (числа на фото и точках) и открытая панель
// обсуждения. Панель — одна на карту: фото открывается лайтбоксом (встроенная
// панель комментариев, как в 3D), а панель — для точки маркера или точки на линии
const { summaries: commentSummaries, summaryOf, loadSummary } = useTrackComments()
const commentPanel = ref(null)
const commentPanelKey = computed(() => {
  const target = commentPanel.value
  if (!target) return ''

  return `${target.trackId}:${target.targetType}:${target.photoId ?? target.pointKey ?? ''}`
})

// Маркеры на карте — снимки всех треков показанного пользователя разом, а не только
// открытого: по ним видно, где сделаны фотографии по всем походам. Снимки из групп
// не дублируем: у группы своя метка со счётчиком.
// В обзоре всех треков фото едут вместе с треками видимой области (bbox) — это
// снимки всех авторов, поэтому групп там нет, а попап только для просмотра
const mapPhotos = computed(() =>
  isAllTracksMode.value
    ? allViewPhotos.value.filter((photo) => !photo.groupId)
    : placedActivePhotos.value.filter((photo) => !photo.groupId)
)

const mapGroups = computed(() => (isAllTracksMode.value ? [] : activeGroups.value))

// Правка фото из попапа: только своим снимкам — сервер меняет фото по сессии,
// а чужие открыты лишь для просмотра (тогда в попапе остаётся ссылка на снимок)
const canEditPhotos = computed(() => !isOtherUserActive.value && Boolean(currentUserId.value))

// Фото открытого трека для 3D-окна: у своего трека — свои, у чужого — владельца
const selectedPhotos = computed(() =>
  photosOfActiveTrack(profileTrack.value?.id ?? selectedId.value)
)

// Показывать ли фото на карте: общий выбор с запоминанием в localStorage.
// Сам свитчер — components/PhotoVisibilitySwitch.vue
const { photosVisible, setPhotosVisible, readStoredPhotoVisibility } = useMapPhotos()
// Показывать ли вершины рядом с треками: свитчер — components/SummitVisibilitySwitch.vue
const { summitsVisible, readStoredSummitVisibility } = useMapSummits()

// Адрес страницы: в нём живёт id открытого трека (см. блок «Адрес страницы» ниже)
const route = useRoute()
const router = useRouter()

// Переключатель видов может попросить режим «все треки в 3D» — решает страница
const emit = defineEmits(['open-3d'])

const mapEl = ref(null)
const fileInputEl = ref(null)
// График высоты: его методы нужны, чтобы подсвечивать точку при наведении на линию
const profileEl = ref(null)
// Полный экран карты (2D и Heatmap): тот же приём, что и в 3D-обзоре — компонент
// растягивается на всё окно, а страница под ним не прокручивается
const isFullscreen = ref(false)
const fsOpenEl = ref(null)
const fsExitEl = ref(null)
let previousFullscreenOverflow = ''
// Загрузка GPX общая с 3D-обзором: выбор файлов, разбор, черновики и отправка —
// в composables/useTrackUpload.js, здесь только разметка и переход к загруженному
// треку. isUploading и authRequired уже пришли из useTracks — они те же
const {
  isParsing,
  drafts,
  error: uploadError,
  uploadButtonLabel,
  openFileDialog,
  onFileChange,
  onDraftRename,
  onDraftDate,
  saveDrafts,
  cancelDrafts
} = useTrackUpload()
const errorMessage = ref('')
// id трека, у которого сейчас сохраняется новое название: его поле ввода заблокировано
const renamingId = ref(null)
// Вид карты (треки или тепловая карта) живёт в общем состоянии: переключатель
// стоит над картой, а выбор переживает переход в 3D-обзор и обратно
const { viewMode, isHeatMode, setViewMode, readStoredViewMode } = useMapViewMode()

let map = null
let leaflet = null
// Слои линий на карте — по одному на трек: у каждой линии свой обработчик клика.
// Порядок в массиве задаёт порядок в SVG: остальные свои треки внизу, выбранный — сверху
let trackLayers = []
let heatLayer = null
// Маркер точки трека под курсором графика высоты
let profileMarker = null
// Подписи на карте: id трека → tooltip. Храним их, чтобы переименование и удаление
// обновляли подпись без перерисовки линий и нового fitBounds
const labelTooltips = new Map()
// Вершины на карте: маркеры с постоянной подписью. Подпись привязана к маркеру
// и снимается вместе с ним, поэтому храним сами маркеры
let summitMarkers = []
// Приближение к треку могли попросить до создания карты (переход по ссылке
// открывается раньше, чем загрузится Leaflet) — доводим его после инициализации
let pendingFitTrack = null
// Слой маркеров фото: отдельный от линий, чтобы перерисовка треков его не трогала
let photoLayer = null
// Маркер фото по id — нужен кнопке «Показать на карте», чтобы открыть попап
const photoMarkers = new Map()
// Слой маркеров-«облачков» с комментариями к точкам открытого трека: отдельный
// от линий и фото, чтобы перерисовка треков и снимков его не трогала
let commentMarkerLayer = null
const commentPointMarkers = new Map()
let lineCommentPopup = null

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

// Калории трека — общей подписи «≈ 640 ккал» достаточно и в списке, и в карточке.
// Вес берётся из профиля, поэтому после его смены оценки пересчитываются сами
const { formatKcal } = useTrackKcal()

// Время в движении. Если в GPX не было отметок времени, метаданные содержат оценку
// по правилу Нейсмита — так и подписываем
function formatMovingTime(track) {
  const minutes =
    Number(track?.movingTimeMin) > 0
      ? Number(track.movingTimeMin)
      : naismithMinutes({ distanceKm: track?.distanceKm, ascentM: track?.ascentM })

  const total = Math.round(minutes)
  if (!(total > 0)) return '—'

  const hours = Math.floor(total / 60)
  const rest = total % 60
  const text = hours ? `${hours} ч${rest ? ` ${rest} мин` : ''}` : `${rest} мин`
  const estimated = track?.timeEstimated === true || !(Number(track?.movingTimeMin) > 0)

  return estimated ? `${text} (оценка)` : text
}

// Список под картой показывает то, что сейчас на карте: свои треки или треки
// выбранного пользователя. Новые — первыми: по дате похода, а у треков прошлой
// версии — по дате записи (см. shared/utils/trackDate.js)
const displayedTracks = computed(() => {
  if (isAllTracksMode.value) return sortTracksByDate(allViewTracks.value)

  return sortTracksByDate(isOtherUserActive.value ? activeTracks.value : tracks.value)
})

// Заголовок списка: у чужих треков сразу видно, чьи они
const displayedTracksTitle = computed(() => {
  if (isAllTracksMode.value) return 'Все треки в видимой области'
  if (!isOtherUserActive.value) return 'Загруженные треки'

  const name = activeUser.value?.name || activeUser.value?.username

  return name ? `Треки пользователя ${name}` : 'Треки другого пользователя'
})

// Поиск по названию среди треков всех пользователей: поле стоит в панели списка всегда.
// Свои треки лежат в браузере целиком, а чужие — нет, поэтому поиск идёт на сервер
// (/api/tracks/search): он возвращает метаданные с именем владельца и не больше своего
// лимита строк. Пока в строке поиска что-то есть, панель показывает найденное
const SEARCH_DEBOUNCE_MS = 300

const searchQuery = ref('')
const searchResults = ref([])
const searchTotal = ref(0)
const isSearching = ref(false)
const searchError = ref('')
// Фильтры списка: выбранные уровни сложности и сортировка. Работают и для
// своих/чужих треков на карте, и для результатов поиска; живут в адресе
const {
  levels: difficultyFilter,
  sort: listSort,
  filters: listFilters
} = useTrackListFilters()
let searchTimer = null
// Номер запроса: ответ на устаревший запрос не должен перебить свежий
let searchRequestId = 0

const trimmedQuery = computed(() => searchQuery.value.trim())
const isSearchActive = computed(() => Boolean(trimmedQuery.value))

// Список в панели: найденное на сервере или то, что сейчас на карте
const rawListedTracks = computed(() =>
  isSearchActive.value ? searchResults.value : displayedTracks.value
)
const listedTracks = computed(() => applyTrackListFilters(rawListedTracks.value, listFilters.value))

// Группы по годам: при сортировке по дате треки одного года идут подряд.
// При сортировке по сложности годы перемешиваются, поэтому показываем один
// плоский список без заголовков годов
const listedTrackGroups = computed(() => {
  if (listSort.value !== 'date') {
    return listedTracks.value.length
      ? [{ key: 'difficulty', year: null, tracks: listedTracks.value }]
      : []
  }

  return groupTracksByYear(listedTracks.value)
})

// Заголовки годов нужны, только когда групп больше одной и список по дате
const showListedTrackYears = computed(
  () => listSort.value === 'date' && listedTrackGroups.value.length > 1
)

// Заголовок панели: в результатах поиска видно сам запрос
const listedTracksTitle = computed(() => {
  if (!isSearchActive.value) return displayedTracksTitle.value

  return `Поиск: «${trimmedQuery.value}»`
})

// Подсвеченная строка: найденные треки живут вне списка карты, поэтому ориентир —
// открытый трек из адреса (/map?user=<id>&track=<id>)
const activeListId = computed(() => {
  if (isSearchActive.value) return routeParam(ROUTE_TRACK_KEY) || null
  if (isAllTracksMode.value) return allTrackId.value

  return isOtherUserActive.value ? otherTrackId.value : selectedId.value
})

// Подсказка вместо пустых строк: «Пока нет треков» — когда показывать нечего,
// в поиске — «Ищем треки…» на время запроса и «Ничего не найдено» после него
const listedTracksEmptyText = computed(() => {
  if (searchError.value) return ''
  if (!isSearchActive.value) {
    if (
      difficultyFilter.value.length &&
      rawListedTracks.value.length &&
      !listedTracks.value.length
    ) {
      return 'Нет треков с выбранной сложностью'
    }
    if (isAllTracksMode.value) {
      if (isAllZoomTooLow.value) return 'Приблизьте карту, чтобы увидеть треки всех пользователей'
      if (isAllTracksLoading.value) return 'Загружаем треки…'
      if (allTracksError.value) return ''

      return 'В видимой области треков нет'
    }

    return 'Пока нет треков'
  }
  if (isSearching.value) return 'Ищем треки…'

  return 'Ничего не найдено'
})

// Найдено больше, чем сервер отдал в списке: так и пишем, чтобы не искали пропажу
const isSearchTruncated = computed(
  () => isSearchActive.value && searchTotal.value > searchResults.value.length
)

// Поиск идёт по всей базе и требует входа, поэтому гостю поле не показываем.
// Сама панель видна всегда: в ней переключатель «Треки пользователя / Все треки»,
// а обзор публичных треков всех пользователей открыт и без входа
const canSearchTracks = computed(() => !authRequired.value)
const isPanelVisible = computed(() => true)

// На телефоне список треков — нижняя шторка над общей строкой кнопок «Треки» и
// «Пользователи»: после выбора трека нужен вид на карту и график высоты, а не строки
// списка. Ширина та же, что у медиазапроса в стилях ниже: раскладку переключает CSS,
// а состояние шторок общее с блоком пользователей и 3D-обзором
const NARROW_LAYOUT_QUERY = '(max-width: 860px)'
const { openSheet, closeMobileSheet, toggleMobileSheet } = useMapMobileSheet()
const isTrackListCollapsed = computed(() => openSheet.value !== 'tracks')

function isNarrowLayout() {
  return typeof window !== 'undefined' && window.matchMedia(NARROW_LAYOUT_QUERY).matches
}

function toggleTrackList() {
  toggleMobileSheet('tracks')
}

function clearSearchResults() {
  searchResults.value = []
  searchTotal.value = 0
  searchError.value = ''
  isSearching.value = false
}

async function runSearch(query) {
  const requestId = ++searchRequestId

  isSearching.value = true
  searchError.value = ''

  try {
    const { tracks: found, total } = await searchAllTracks(query)

    // Пока запрос летел, строку поиска изменили — этот ответ больше не нужен
    if (requestId !== searchRequestId) return

    searchResults.value = found
    searchTotal.value = total
  } catch (error) {
    if (requestId !== searchRequestId) return

    searchResults.value = []
    searchTotal.value = 0

    // Гостю поиск недоступен — вместо ошибки молчим, панель ему и не показывается
    if (!isUnauthorized(error)) {
      searchError.value = toMessage(error, 'Не удалось выполнить поиск')
    }
  } finally {
    if (requestId === searchRequestId) isSearching.value = false
  }
}

// Запрос уходит не на каждую букву: пауза в наборе
watch(searchQuery, (value) => {
  if (searchTimer) clearTimeout(searchTimer)

  const query = value.trim()

  if (!query) {
    searchRequestId += 1
    clearSearchResults()

    return
  }

  searchTimer = setTimeout(() => runSearch(query), SEARCH_DEBOUNCE_MS)
})

// Трек другого пользователя, к которому карту приблизили кликом в списке
const otherTrackId = ref(null)

// Открытый трек для графика высоты: свой выбранный, а пока на карте показан чужой
// пользователь — тот его трек, на который кликнули в списке справа. Ничего не
// открыто — графика нет
const profileTrack = computed(() => {
  if (isAllTracksMode.value) return allSelectedTrack.value
  if (!isOtherUserActive.value) return selectedTrack.value

  return activeTracks.value.find((track) => track.id === otherTrackId.value) ?? null
})

// Страница трека живёт по slug; трек без slug открываем по id — сервер сам
// приведёт адрес к текущему slug
function trackPageLink(track) {
  const slug = String(track?.slug ?? '').trim()

  return `/track/${encodeURIComponent(slug || track?.id || '')}`
}

// Сегменты для графика высоты: в обзоре всех треков линия из bbox без высоты,
// поэтому график строится только по догруженным точкам выбранного трека
const profileSegments = computed(() => {
  if (isAllTracksMode.value) return allSelectedSegments.value

  return profileTrack.value?.segments ?? []
})

// Цвет маркера на карте при наведении на профиль — тот же, что у линии открытого
// трека: и свой, и чужой выбранный трек рисуются цветом выбранного трека из настроек
const profileAccent = computed(() => lineStyles.value.selected.color)

// Курсор на графике высоты: на карте показываем, где это место на треке.
// Карты ещё нет (или трек уже не открыт) — маркер просто убираем
function onProfileHover(point) {
  if (!map || !leaflet || !point) {
    clearProfileMarker()

    return
  }

  const latLng = [point.lat, point.lon]

  if (profileMarker) {
    profileMarker.setLatLng(latLng)

    return
  }

  // Цвет обводки маркера — как у линии трека, к которому относится график
  profileMarker = leaflet
    .circleMarker(latLng, { ...PROFILE_POINT_STYLE, color: profileAccent.value })
    .addTo(map)
}

function clearProfileMarker() {
  if (!profileMarker) return

  profileMarker.remove()
  profileMarker = null
}

// 3D-вид открытого трека: своя карта на MapLibre в модальном окне, Leaflet не трогаем
const is3dOpen = ref(false)

// Трек под 3D-видом — тот же, что у профиля высоты: свой или чужой открытый
const track3dId = computed(() => profileTrack.value?.id ?? null)

function open3dView() {
  clearProfileMarker()
  is3dOpen.value = true
}

// Открыли другой трек, пока 3D-вид был открыт, — окно закрываем: в нём старый трек
watch(track3dId, () => {
  is3dOpen.value = false
})

// Переименование строки — только у своих треков и вне результатов поиска:
// в выдаче лежат чужие строки, а с ними ничего делать нельзя
const canEditListTracks = computed(
  () => !isOtherUserActive.value && !isSearchActive.value && !isAllTracksMode.value
)

// Правки открытого трека — только у своего: в своём списке рядом лежат и чужие
// треки с участием, у них есть ownerId, менять их нельзя
const canManageOpenTrack = computed(
  () => canEditListTracks.value && Boolean(profileTrack.value) && !profileTrack.value.ownerId
)

// Клик по автору в карточке трека, в поиске или в окне участников: показываем все
// треки этого человека, как при выборе в блоке справа. Из обзора всех треков выходим,
// поиск сбрасываем, чтобы список снова показывал треки выбранного автора
function openOwnerTracks(target) {
  const ownerId = target?.ownerId
  if (!ownerId) return

  searchQuery.value = ''

  if (isAllTracksMode.value) setAllTracksMode(false)

  if (ownerId === currentUserId.value) {
    clearActiveUser()

    return
  }

  if (activeUserId.value === ownerId) return

  showUserTracks({ id: ownerId })
}

// Редактор трека: только для своего трека — чужой править нельзя, да и список
// своих треков без сессии не приходит. Открытый редактор хранится снимком
// { id, name }: окно полноэкранное, страница под ним недоступна, поэтому
// подменять трек «на лету» не нужно, а точки редактор грузит сам.
// Кнопка редактора стоит под картой у открытого трека
const editorTrack = ref(null)

function openTrackEditor(track = null) {
  if (isOtherUserActive.value) return

  // Кнопка под картой приносит открытый трек; запасной вариант — текущий на карте
  const target = track?.id ? track : selectedTrack.value

  if (!target?.id || target.ownerId) return

  // Редактор полноэкранный, как и 3D-вид: одновременно они не нужны
  is3dOpen.value = false
  editorTrack.value = { id: target.id, name: target.name }
}

// Ручное создание трека: тот же редактор, только пустой — сохранение в нём создаёт
// новый трек (POST /api/tracks/manual). Кнопка стоит рядом с загрузкой GPX: оба
// пути добавляют трек в список и сразу открывают его
function openNewTrackEditor() {
  if (authRequired.value) return

  is3dOpen.value = false
  editorTrack.value = { id: '', name: '' }
}

function closeTrackEditor() {
  editorTrack.value = null
}

// Разделение трека: та же проверка владельца, что и у редактора. Окно
// полноэкранное, поэтому одновременно с редактором и 3D-видом его не открываем.
// Точки загружает сам TrackSplit, здесь храним только id и название
const splitTrackSource = ref(null)

function openTrackSplit(track = null) {
  if (isOtherUserActive.value) return

  const target = track?.id ? track : selectedTrack.value

  if (!target?.id || target.ownerId) return

  is3dOpen.value = false
  editorTrack.value = null
  splitTrackSource.value = { id: target.id, name: target.name }
}

function closeTrackSplit() {
  splitTrackSource.value = null
}

// Сервер разделил трек: первая часть заменила исходный трек (тот же id), остальные
// пришли новыми треками. addTracks заменит исходный в списке и поднимет части наверх,
// первой откроется первая часть. Фото сервер уже перепривязал — перечитываем их
async function onTrackSplit({ sourceName, parts }) {
  splitTrackSource.value = null

  if (!Array.isArray(parts) || !parts.length) return

  const added = addTracks(
    parts.map((part) => {
      const { segments, ...meta } = part

      return { meta, segments }
    })
  )

  if (!added.length) return

  await leaveAllTracksForOwnTrack(added[0].id)
  syncRoute()
  await loadPhotos({ force: true })

  pushToast({
    title: `Трек разделён, частей: ${added.length}`,
    text: `Первая часть заменила исходный трек «${sourceName || 'Трек'}», остальные созданы новыми. Фото привязаны заново.`,
    duration: 10000
  })
}

// Редактор сохранил трек: сервер пересчитал метрики и вернул новые точки.
// Фото после правки геометрии могли перепривязаться — перечитываем их
async function onTrackEdited({ meta, segments }) {
  if (!meta?.id) return

  // Трек, нарисованный вручную, в списке ещё не значится — добавляем его первым,
  // как после загрузки GPX. Открытые чужие треки при этом уступают место своим:
  // новый трек принадлежит текущему пользователю
  if (!applyTrackEdit(meta.id, meta, segments)) {
    if (isOtherUserActive.value) clearActiveUser()

    addTrack(meta, segments)
    await leaveAllTracksForOwnTrack(meta.id)
    syncRoute()
  }

  await loadPhotos({ force: true })
}

// Наведение на линию открытого трека подсвечивает ближайшую точку графика —
// обратная связь к маркеру, который двигается по наведению на сам график
function profileLineHandlers() {
  return {
    mousemove: (event) => profileEl.value?.highlightNearest(event.latlng),
    mouseout: () => profileEl.value?.clearHighlight()
  }
}

// Отрезки трека в формате Leaflet: [lat, lon]. Слишком короткие рисовать нечего
function toLatLngSegments(segments) {
  return segments
    .map((segment) => segment.map(([lon, lat]) => [lat, lon]))
    .filter((latLngs) => latLngs.length > 1)
}

function layerFromSegments(latLngSegments, style, handlers = null) {
  return leaflet.layerGroup(
    latLngSegments.map((latLngs) => {
      const line = leaflet.polyline(latLngs, style)
      if (handlers) line.on(handlers)

      return line
    })
  )
}

// Текст подписи: название трека вводит пользователь, поэтому в tooltip оно попадает
// только текстом — разметка из названия в DOM не попадёт. В обзоре всех треков после
// названия в скобках стоит автор (см. trackLabelText)
function labelText(track, withOwner = false) {
  return trackLabelText(track, { withOwner }).replace(
    /[&<>"']/g,
    (char) => LABEL_ESCAPES[char]
  )
}

// Точка подписи — середина трека: Math.floor(points.length / 2). Точки уже прорежены
// сервером, так что подпись встаёт примерно в середину линии
function labelPoint(latLngSegments) {
  const points = latLngSegments.flat()

  return points.length ? points[Math.floor(points.length / 2)] : null
}

// Подпись трека: постоянный tooltip над серединой линии. Клик по названию открывает
// трек — ровно как клик по его линии: трек становится выбранным, попадает в адрес
// страницы, под картой появляются его статистика и график высоты, а строка в списке
// подсвечивается
function addLabel(entry) {
  const point = labelPoint(entry.segments)
  if (!point) return

  const id = entry.track.id
  const className = entry.active ? `${LABEL_CLASS} ${LABEL_ACTIVE_CLASS}` : LABEL_CLASS

  const tooltip = leaflet
    .tooltip({ ...LABEL_OPTIONS, className })
    .setLatLng(point)
    .setContent(labelText(entry.track, Boolean(entry.all)))
    .addTo(map)

  // Трек ищем среди нарисованных: подпись живёт дольше объекта трека — переименование
  // заменяет объект, а подпись остаётся той же
  tooltip.on('click', () => {
    const current = drawnTracks().find((item) => item.track.id === id)

    if (current) onTrackClick(current.track)
  })

  labelTooltips.set(id, tooltip)
}

// Ключ вершины: одна и та же гора может быть у нескольких треков (у каждого своя
// строка в базе), а точка на карте должна быть одна
function summitKey(summit) {
  return `${summit.name}|${Number(summit.lat).toFixed(5)}|${Number(summit.lon).toFixed(5)}`
}

// Вершины нарисованных треков: коралловая точка и постоянная подпись с названием.
// Высота в подпись не входит — она есть в карточке трека, а на карте важнее имя
function addSummits(entries) {
  // Вершины скрыли свитчером — меток нет
  if (!summitsVisible.value) return

  const seen = new Set()

  for (const entry of entries) {
    const summits = Array.isArray(entry.track.summits) ? entry.track.summits : []

    for (const summit of summits) {
      const lat = Number(summit?.lat)
      const lon = Number(summit?.lon)
      if (!summit?.name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue

      const key = summitKey(summit)
      if (seen.has(key)) continue

      seen.add(key)

      const marker = leaflet
        .circleMarker([lat, lon], {
          radius: 5,
          color: '#ffffff',
          weight: 1.5,
          fillColor: SUMMIT_COLOR,
          fillOpacity: 1,
          interactive: false
        })
        .bindTooltip(String(summit.name), { ...SUMMIT_OPTIONS, className: SUMMIT_CLASS })
        .addTo(map)

      summitMarkers.push(marker)
    }
  }
}

// --- Фото на карте ---------------------------------------------------------
// Маркеры с превью у всех своих снимков (все треки сразу) и метки групп
// «Группа: N фото» другого цвета. Подписи и названия групп попадают в DOM
// только через textContent: пользовательский текст разметкой не становится

// Число комментариев к фото: сводка приходит по треку снимка, поэтому у фото
// без привязки к треку бейджа нет
function photoCommentCount(photo) {
  if (!photo?.trackId) return 0

  const summary = summaryOf(photo.trackId)
  const target = (summary.photos ?? []).find((item) => item.photoId === photo.id)

  return Number(target?.count) || 0
}

// Иконка и попап — общие с картой трека (utils/mapPhotoMarkers.js), здесь только
// бейдж комментариев и кнопка редактора своего фото
function photoMarkerIcon(photo) {
  return buildPhotoMarkerIcon(leaflet, photo, { commentCount: photoCommentCount(photo) })
}

function photoPopupContent(photo) {
  // Клик по фото открывает лайтбокс — то же окно, что в 3D-режиме: снимок на
  // весь экран и комментарии рядом (на десктопе справа, на мобильном снизу)
  const root = buildPhotoPopupContent(photo, {
    onOpen: openPhotoLightbox,
    openTitle: 'Открыть фото и комментарии'
  })

  // Своё фото правится прямо с карты: кнопка открывает редактор, где меняются
  // подпись и место съёмки (components/PhotoEditor.vue). У чужого снимка кнопки
  // нет — остаётся ссылка на большую версию, она откроется новой вкладкой.
  // В обзоре всех треков фото тоже только для просмотра: там чужие треки и линии
  if (canEditPhotos.value && !isAllTracksMode.value) {
    const editButton = document.createElement('button')

    editButton.type = 'button'
    editButton.className = 'track-photo-popup__edit'
    editButton.textContent = 'Редактировать фото'
    editButton.addEventListener('click', () => openPhotoEditor(photo))
    root.append(editButton)
  } else {
   
  }

  return root
}

function groupMarkerIcon(group) {
  const element = document.createElement('div')

  element.className = 'track-photo-group-marker'
  element.textContent = `Группа: ${group.photosCount} фото`

  return leaflet.divIcon({
    html: element,
    className: 'track-photo-group-marker-wrapper',
    iconSize: null
  })
}

// Список фото группы в попапе: превью открывают большую версию
function groupPopupContent(group) {
  const root = document.createElement('div')

  root.className = 'track-photo-popup'

  const title = document.createElement('p')

  title.className = 'track-photo-popup__title'
  title.textContent = group.name || 'Группа фото'
  root.append(title)

  const list = document.createElement('div')

  list.className = 'track-photo-popup__list'

  for (const photo of photosOfActiveGroup(group.id)) {
    const link = document.createElement('a')

    link.className = 'track-photo-popup__thumb'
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

function clearPhotoMarkers() {
  if (photoLayer) {
    photoLayer.remove()
    photoLayer = null
  }

  photoMarkers.clear()
}

function addPhotoMarker(photo) {
  if (!photoLayer || photo.lat === null || photo.lng === null) return

  const marker = leaflet.marker([photo.lat, photo.lng], {
    icon: photoMarkerIcon(photo),
    title: photo.caption || 'Фото'
  })

  // Карточка попапа — стеклянная, как у попапов 3D-карты, поэтому и кнопки закрытия
  // в ней нет: попап закрывается кликом по карте или повторным кликом по маркеру
  marker.bindPopup(photoPopupContent(photo), { maxWidth: 260, closeButton: false })
  marker.addTo(photoLayer)
  photoMarkers.set(photo.id, marker)
}

function addGroupMarker(group) {
  if (!photoLayer || group.centerLat === null || group.centerLng === null) return

  const marker = leaflet.marker([group.centerLat, group.centerLng], {
    icon: groupMarkerIcon(group),
    title: group.name
  })

  marker.bindPopup(groupPopupContent(group), { maxWidth: 280, closeButton: false })
  marker.addTo(photoLayer)
}

function renderPhotoMarkers() {
  if (!map || !leaflet) return

  clearPhotoMarkers()

  // Фото скрыли свитчером или включена тепловая карта: там маркеров нет
  if (!photosVisible.value || isHeatMode.value) return

  photoLayer = leaflet.layerGroup().addTo(map)

  for (const photo of mapPhotos.value) addPhotoMarker(photo)
  for (const group of mapGroups.value) addGroupMarker(group)
}

// «Показать на карте» из блока фото: приближаемся к снимку и открываем его попап.
// Фото могли скрыть переключателем — тогда сначала показываем их обратно

// --- Комментарии на карте ---------------------------------------------------
// Открытая панель одна: фото, маркер точки или точка, выбранная на линии.

function closeCommentPanel() {
  commentPanel.value = null
}

async function onCommentsChanged() {
  const target = commentPanel.value
  if (target?.trackId) await loadSummary(target.trackId, { force: true })
}

// Фото из попапа маркера: лайтбокс с лентой снимков того же трека (как в 3D)
// и встроенной панелью комментариев. Попап не закрываем — после закрытия
// лайтбокса возвращаемся к нему же
const lightboxPhoto = ref(null)
const lightboxPhotos = computed(() => photoSequence(mapPhotos.value, lightboxPhoto.value).items)

function openPhotoLightbox(photo) {
  if (!photo?.id) return

  closeLineCommentPopup()
  lightboxPhoto.value = photo
}

function openPointComments(trackId, point) {
  const lat = Number(point?.lat)
  const lon = Number(point?.lon)
  if (!trackId || !Number.isFinite(lat) || !Number.isFinite(lon)) return

  closeLineCommentPopup()
  map?.closePopup()
  commentPanel.value = {
    trackId,
    targetType: COMMENT_TARGET_POINT,
    pointKey: point.pointKey || commentPointKey(lat, lon),
    lat,
    lon,
    distanceM: Number.isFinite(Number(point.distanceM)) ? Number(point.distanceM) : null
  }
  loadSummary(trackId)
}

function onProfileCommentClick(marker) {
  const track = profileTrack.value
  if (track?.id) openPointComments(track.id, marker)
}

// Маркеры-«облачка» с числом комментариев у точек открытого трека. Слой
// отдельный от фото и линий, поэтому не мешает кликам по треку и не ломает
// маркеры снимков
const openPointMarkers = computed(() => {
  const track = profileTrack.value
  if (!track?.id) return []

  return summaryOf(track.id).points ?? []
})

function commentMarkerIcon(point) {
  const element = document.createElement('div')

  element.className = 'track-comment-marker'
  element.textContent = String(point.count)
  element.title = `Комментарии к точке: ${point.count}`
  element.setAttribute('aria-label', `Комментарии к точке: ${point.count}`)

  return leaflet.divIcon({
    html: element,
    className: 'track-comment-marker-wrapper',
    iconSize: [30, 30],
    iconAnchor: [15, 27]
  })
}

function clearCommentMarkers() {
  if (commentMarkerLayer) {
    commentMarkerLayer.remove()
    commentMarkerLayer = null
  }

  commentPointMarkers.clear()
}

function renderCommentMarkers() {
  if (!map || !leaflet) return

  clearCommentMarkers()

  if (isHeatMode.value || isAllTracksMode.value) return

  const track = profileTrack.value
  if (!track?.id) return

  const points = summaryOf(track.id).points ?? []
  if (!points.length) return

  commentMarkerLayer = leaflet.layerGroup().addTo(map)

  for (const point of points) {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue

    const marker = leaflet.marker([point.lat, point.lon], {
      icon: commentMarkerIcon(point),
      title: `Комментарии к точке: ${point.count}`,
      bubblingMouseEvents: false,
      zIndexOffset: 400
    })

    marker.on('click', (event) => {
      if (event?.originalEvent) leaflet.DomEvent.stopPropagation(event.originalEvent)

      openPointComments(track.id, point)
    })
    marker.addTo(commentMarkerLayer)
    commentPointMarkers.set(point.pointKey, marker)
  }
}

function closeLineCommentPopup() {
  if (!lineCommentPopup) return

  if (!map || map.hasLayer(lineCommentPopup)) lineCommentPopup.remove()

  lineCommentPopup = null
}

// Клик по уже открытой линии (или правый клик): предлагаем прокомментировать
// это место. Точка проецируется на линию и привязывается к уже существующей
// ветке, если рядом (в пределах COMMENT_POINT_SNAP_M) уже есть обсуждение
function openLineCommentPopup(track, latlng) {
  if (!map || !leaflet || !track?.id || !latlng) return

  const nearest = track.segments?.length
    ? nearestTrackPoint(track.segments, latlng.lat, latlng.lng)
    : null
  const base = nearest ?? { lat: latlng.lat, lon: latlng.lng, distanceM: 0 }
  const points = summaryOf(track.id).points ?? []
  const snapped = nearestCommentPoint(points, base.lat, base.lon, COMMENT_POINT_SNAP_M)
  const point = snapped
    ? {
        lat: snapped.lat,
        lon: snapped.lon,
        distanceM: snapped.distanceM,
        pointKey: snapped.pointKey,
        count: snapped.count
      }
    : {
        lat: base.lat,
        lon: base.lon,
        distanceM: base.distanceM,
        pointKey: commentPointKey(base.lat, base.lon),
        count: 0
      }

  closeLineCommentPopup()

  const root = document.createElement('div')

  root.className = 'track-map__line-comment'

  const hint = document.createElement('p')

  hint.className = 'track-map__line-comment-hint'
  hint.textContent = point.count > 0
    ? `Здесь уже есть обсуждение · ${point.count}`
    : 'Точка на треке'
  root.append(hint)

  const button = document.createElement('button')

  button.type = 'button'
  button.className = 'track-map__line-comment-button'
  button.textContent = 'Комментировать это место'
  button.addEventListener('click', (event) => {
    event.stopPropagation()
    map?.closePopup()
    openPointComments(track.id, point)
  })
  root.append(button)

  lineCommentPopup = leaflet
    .popup({ className: 'track-map__line-comment-popup', closeButton: false, offset: [0, -6] })
    .setLatLng([latlng.lat, latlng.lng])
    .setContent(root)
  lineCommentPopup.openOn(map)
}

async function focusPhoto(photo) {
  if (!map || !leaflet || photo.lat === null || photo.lng === null) return

  // В тепловой карте маркеров фото нет — возвращаемся к виду с треками
  if (isHeatMode.value) setViewMode(VIEW_TRACKS)

  setPhotosVisible(true)

  map.setView([photo.lat, photo.lng], Math.max(map.getZoom(), 14), { animate: false })

  // Маркеры перерисовывают watch на photosVisible, isHeatMode и mapPhotos —
  // дожидаемся их, чтобы открыть попап уже у готового маркера
  await nextTick()

  photoMarkers.get(photo.id)?.openPopup()
}

// Переход из сетки фото публичного профиля: /map?user=<username>&track=<id>&photo=<id>.
// Ждём, пока загрузятся треки и снимки выбранного человека, затем приближаемся к фото
let lastRoutePhoto = ''

async function applyRoutePhoto() {
  const photoId = routeParam(ROUTE_PHOTO_KEY)
  if (!photoId || photoId === lastRoutePhoto) return

  const photo = mapPhotos.value.find((item) => item.id === photoId)
  if (!photo) return

  lastRoutePhoto = photoId
  await focusPhoto(photo)
}

watch(
  () => [routeParam(ROUTE_PHOTO_KEY), mapPhotos.value.length, activeTracks.value.length].join('|'),
  () => nextTick(applyRoutePhoto),
  { flush: 'post' }
)

// Редактор фото: карточка поверх страницы с превью, подписью и картой места
// (components/PhotoEditor.vue). Открывается кнопкой в попапе маркера. Снимок
// храним копией: список с сервера обновляется, а открытое фото подменять нельзя
const photoEditorPhoto = ref(null)

function openPhotoEditor(photo) {
  if (!canEditPhotos.value || !photo?.id) return

  // Попап закрываем: редактор всё равно закрывает собой карту
  map?.closePopup()
  photoEditorPhoto.value = { ...photo }
}

function closePhotoEditor() {
  photoEditorPhoto.value = null
}

// Фото сохранили: редактор уже перечитал список (usePhotos.updatePhoto), маркеры
// перерисованы — приближаемся к новому месту и открываем попап этого снимка
async function onPhotoSaved(photo) {
  photoEditorPhoto.value = null

  if (!photo || photo.lat === null || photo.lng === null) return

  await focusPhoto(photo)
}

// Видимая область карты в виде { bbox, zoom } для запроса обзора всех треков
function currentMapView() {
  if (!map) return null

  const bounds = map.getBounds()
  const bbox = bboxFromLeafletBounds([
    [bounds.getSouth(), bounds.getWest()],
    [bounds.getNorth(), bounds.getEast()]
  ])

  if (!bbox) return null

  return { bbox, zoom: map.getZoom() }
}

function queryAllTracks() {
  if (!map || !isAllTracksMode.value) return

  const view = currentMapView()
  if (view) scheduleAllTracks(view)
}

// Текущий центр и масштаб обычной карты — в формате MapLibre, чтобы 3D-обзор
// открылся на том же месте (карта сдвинулась сама или пользователь её двигал)
function saveMapHandoff() {
  if (!map) return

  const center = map.getCenter()

  setMapHandoff({ center: [center.lng, center.lat], zoom: map.getZoom() })
}

function clearAllHover() {
  if (allHoverTooltip) allHoverTooltip.remove()
}

function allHoverContent(track) {
  const content = document.createElement('div')
  content.className = 'track-map__all-tooltip-text'
  const name = document.createElement('strong')
  name.textContent = track.name
  content.append(name)

  if (track.ownerName) {
    const owner = document.createElement('span')
    owner.textContent = track.ownerName
    content.append(' · ', owner)
  }

  return content
}

// Наведение на линию в обзоре всех треков: имя трека и автор во всплывающей подсказке
function allTrackHoverHandlers(entry) {
  const show = (event) => {
    if (!map || !leaflet || !event?.latlng) return

    if (!allHoverTooltip) {
      allHoverTooltip = leaflet.tooltip({
        direction: 'top',
        offset: [0, -6],
        className: 'track-map__all-tooltip'
      })
    }

    allHoverTooltip.setLatLng(event.latlng).setContent(allHoverContent(entry.track))
    if (!map.hasLayer(allHoverTooltip)) allHoverTooltip.addTo(map)
  }

  return {
    mouseover: show,
    mousemove: show,
    mouseout: clearAllHover
  }
}

function clearLayers() {
  for (const layer of trackLayers) layer.remove()

  trackLayers = []
  clearAllHover()

  // Маркер точки с графика живёт на карте отдельно от линий
  clearProfileMarker()

  // Подписи живут на карте отдельно от линий — снимаем их вместе с линиями
  for (const tooltip of labelTooltips.values()) tooltip.remove()

  labelTooltips.clear()

  // Вершины тоже: подписи снимаются вместе с маркерами
  for (const marker of summitMarkers) marker.remove()

  summitMarkers = []
}

// Какие треки сейчас на карте: все свои (выбранный помечен active) и/или все треки
// пользователя из блока справа. По этому списку строятся и линии, и подписи
function drawnTracks() {
  // Все треки в видимой области: чужие, только для просмотра. Выбранный трек один —
  // тот, что открыт в списке или ссылкой, он рисуется цветом выбранного трека
  if (isAllTracksMode.value) {
    return allViewTracks.value.map((track) => ({
      track,
      all: true,
      active: track.id === allTrackId.value
    }))
  }

  const list = []

  // Свои треки рисуем, только если на карте не показывают другого пользователя:
  // выбранный — цветом выбранного трека и толще, остальные — цветом «остальных»
  if (!isOtherUserActive.value) {
    for (const track of tracks.value) {
      list.push({
        track,
        // Выбранный трек подписан всегда, независимо от масштаба
        active: track.id === selectedId.value
      })
    }
  }

  // Треки пользователя, выбранного в блоке справа
  for (const track of activeTracks.value) {
    list.push({
      track,
      // Активный чужой трек — тот, к которому приблизили карту кликом в списке
      active: track.id === otherTrackId.value
    })
  }

  return list
}

// Тот же список, но с геометрией. Файл трека мог не загрузиться с сервера — такие
// треки в отрисовку не попадают, иначе добавились бы пустые линии и пустые подписи
function drawnTrackEntries() {
  return drawnTracks()
    .map((entry) => ({ ...entry, segments: toLatLngSegments(entry.track.segments) }))
    .filter((entry) => entry.segments.length)
}

// Программное приближение — без анимации: иначе Leaflet отбрасывает следующее
// приближение, попавшее в момент анимации, и карта остаётся на прежнем месте
function fitBoundsNow(bounds) {
  map.fitBounds(bounds, { padding: FIT_PADDING, animate: false })
}

// Отрезки группы треков. Нужны, чтобы приблизить карту к открытому треку или ко всем
// линиям сразу: у каждого трека свой слой, а границы считаются по общему набору точек
function segmentsOf(entries) {
  const segments = []

  for (const entry of entries) segments.push(...entry.segments)

  return segments
}

// Линия одного трека. Клик по линии открывает трек так же, как клик по строке списка:
// трек становится выбранным, в адрес страницы попадает его id (/map?track=<id> или
// /map?user=<id>&track=<id>), под картой появляются его статистика, фото и график
// высоты, а строка в списке подсвечивается
function addTrackLine(entry, style, handlers = null) {
  const openCommentPrompt = (event) => {
    if (!event?.latlng) return

    if (event.originalEvent) {
      event.originalEvent.stopPropagation?.()
      leaflet.DomEvent.preventDefault(event.originalEvent)
    }

    openLineCommentPopup(entry.track, event.latlng)
  }

  const layer = layerFromSegments(entry.segments, style, {
    ...handlers,
    click: (event) => {
      // Первый клик открывает трек, как раньше; повторный клик по уже открытой
      // линии (или правый клик) предлагает прокомментировать это место
      if (profileTrack.value?.id === entry.track.id) {
        openCommentPrompt(event)

        return
      }

      onTrackClick(entry.track)
    },
    contextmenu: openCommentPrompt
  })

  trackLayers.push(layer.addTo(map))
}

// Линии на карте: все свои треки (выбранный — толще и поверх остальных) и все треки
// пользователя из блока справа. Для каждой линии сразу ставим подпись с названием
function renderTracks() {
  if (!map || !leaflet) return

  clearLayers()

  // Список треков и блок статистики меняют высоту карты, поэтому пересчитываем её размер
  map.invalidateSize()

  // В режиме тепловой карты линии треков не рисуем и подписывать нечего
  if (isHeatMode.value) return

  const entries = drawnTrackEntries()
  if (!entries.length) return

  // Обзор всех треков: цвета из настроек профиля — выбранный трек (один) цветом
  // выбранного и толще, все остальные цветом «остальных».
  // Карту здесь не приближаем: видимую область задаёт пользователь, а не список
  if (isAllTracksMode.value) {
    const allTrackStyle = (entry) =>
      entry.active ? lineStyles.value.selected : lineStyles.value.other

    for (const entry of entries) {
      if (entry.active) continue

      addTrackLine(entry, allTrackStyle(entry), allTrackHoverHandlers(entry))
    }

    for (const entry of entries) {
      if (!entry.active) continue

      addTrackLine(
        entry,
        allTrackStyle(entry),
        { ...allTrackHoverHandlers(entry), ...profileLineHandlers() }
      )
    }

    // Подписи видимых треков: на мелком масштабе их прячет labels-hidden, как и
    // в обычном режиме, поэтому плашка активного трека остаётся на виду всегда
    for (const entry of entries) addLabel(entry)

    // Вершины видимых треков — поверх линий, со своими постоянными подписями
    addSummits(entries)

    return
  }

  const otherEntries = []
  // Выбранный трек — один: он рисуется последним и ложится сверху остальных
  const selectedEntries = []
  const labelled = new Set()

  for (const entry of entries) {
    if (entry.active) selectedEntries.push(entry)
    else otherEntries.push(entry)

    // Свои треки можно открыть и из блока справа — тогда трек попадает в список дважды,
    // а подпись на него нужна одна
    if (labelled.has(entry.track.id)) continue

    labelled.add(entry.track.id)
    addLabel(entry)
  }

  // Порядок добавления задаёт порядок в SVG: остальные треки — внизу, выбранный — сверху
  for (const entry of otherEntries) addTrackLine(entry, lineStyles.value.other)

  // У выбранного трека есть график высоты — по наведению на его линию график
  // подсвечивает соответствующую точку
  for (const entry of selectedEntries) {
    addTrackLine(entry, lineStyles.value.selected, profileLineHandlers())
  }

  // Вершины нарисованных треков — поверх линий, со своими постоянными подписями
  addSummits(entries)

  const selectedSegments = segmentsOf(selectedEntries)

  // Все нарисованные отрезки: по ним карта вписывает треки целиком
  const lines = segmentsOf(entries)

  // Открытый трек показываем крупно: свой выбранный или чужой, к которому приблизились
  // кликом или ссылкой. Если открытого трека нет — вписываем в карту все линии.
  // Правило одинаковое для любой перерисовки: иначе повторная загрузка списков
  // отменила бы приближение, которое просили кликом или ссылкой
  const target = selectedSegments.length ? selectedSegments : lines
  // Вершины рядом входят в охват: вершина стоит в стороне от линии, и без неё
  // подпись вершины осталась бы за краем кадра
  const fitted = selectedEntries.length ? selectedEntries : entries

  fitBoundsNow(
    leaflet.latLngBounds([
      ...target.flat(),
      ...fitted.flatMap((entry) => summitLatLngPoints(entry.track.summits))
    ])
  )
}

// flush: 'post' — рисуем после того, как отрисованы список и статистика,
// иначе fitBounds посчитает границы по устаревшему размеру карты
watch(selectedTrack, renderTracks, { flush: 'post' })
// Список своих треков изменился — линий на карте стало больше или меньше
watch(tracks, renderTracks, { flush: 'post' })
// Пришли треки выбранного пользователя или их убрали — перерисовываем карту
watch(activeTracks, renderTracks, { flush: 'post' })
// Открыли другой трек чужого пользователя: у него другая толщина линии и свой график
// высоты, поэтому линии надо перерисовать (и приблизить карту к открытому треку)
watch(otherTrackId, renderTracks, { flush: 'post' })
// Пришли треки всех пользователей в видимой области или сменился открытый из них
watch(allViewTracks, renderTracks, { flush: 'post' })
watch(allTrackId, renderTracks, { flush: 'post' })
// Поменяли цвета или ширину линий в настройках профиля — перерисовываем линии
watch(lineStyles, renderTracks, { flush: 'post' })
watch(allViewTracks, updateHeatLayer, { flush: 'post' })
// Трек из прежней области остался открытым, а в новой его нет — снимаем выделение
watch(allViewTracks, (list) => {
  if (!isAllTracksMode.value || !allTrackId.value) return
  if (!list.some((track) => track.id === allTrackId.value)) allTrackId.value = null
})

// Фото: маркеры всех снимков показанного пользователя и метки его групп, а в
// обзоре всех треков — снимки видимой области. Перерисовываем, когда пришли данные,
// сменился человек или вид карты и когда фото скрыли свитчером — и только после
// отрисовки линий и статистики
watch(mapPhotos, renderPhotoMarkers, { flush: 'post' })
watch([mapGroups, isHeatMode, photosVisible], renderPhotoMarkers, {
  flush: 'post'
})
// Свитчер «Вершины» переключили — перерисовываем линии с метками вершин или без них
watch(summitsVisible, renderTracks, { flush: 'post' })

// Комментарии: бейджи на фото перерисовываются, когда пришла сводка трека;
// для показанных снимков сводки запрашиваются один раз на трек (не больше 60),
// а маркеры точек и профиль высоты живут только у открытого трека
function loadSummaryForPhotos(photos) {
  const trackIds = [...new Set((photos ?? []).map((photo) => photo?.trackId).filter(Boolean))]

  for (const trackId of trackIds.slice(0, 60)) loadSummary(trackId)
}

watch(commentSummaries, renderPhotoMarkers, { flush: 'post' })
watch(mapPhotos, loadSummaryForPhotos, { flush: 'post' })
watch(() => profileTrack.value?.id, (id) => { if (id) loadSummary(id) }, { flush: 'post' })

// График высоты в обзоре всех треков: bbox-ответ несёт линию без высоты, поэтому
// точки выбранного трека догружаем — по ним строятся профиль, набор и сброс
async function loadAllSelectedSegments(track) {
  const key = track?.id ? `${track.ownerId ?? ''}:${track.id}` : ''
  const requestId = ++allSegmentsRequestId

  if (!key) {
    allSelectedSegments.value = []

    return
  }

  const cached = allSegmentsCache.get(key)
  if (cached) {
    allSelectedSegments.value = cached

    return
  }

  // Пока грузим другой трек, старые точки не должны попасть на новый график
  allSelectedSegments.value = []

  try {
    const segments = await fetchTrackSegments(track.id, track.ownerId || null)

    if (allSegmentsCache.size >= ALL_SEGMENTS_CACHE_LIMIT) {
      allSegmentsCache.delete(allSegmentsCache.keys().next().value)
    }
    allSegmentsCache.set(key, segments)
    if (requestId !== allSegmentsRequestId) return

    allSelectedSegments.value = segments
  } catch {
    // Не догрузилось — график не показываем, линия из bbox на карте осталась
  }
}

watch(
  [isAllTracksMode, allSelectedKey],
  ([allMode]) => {
    if (allMode && allSelectedTrack.value) {
      loadAllSelectedSegments(allSelectedTrack.value)

      return
    }

    allSegmentsRequestId += 1
    allSelectedSegments.value = []

    // Вышли из обзора — кэш высот не нужен: трек могли поправить
    if (!allMode) allSegmentsCache.clear()
  },
  { flush: 'post' }
)
watch(
  [() => profileTrack.value?.id, openPointMarkers, isHeatMode, isAllTracksMode],
  renderCommentMarkers,
  { flush: 'post' }
)

// Переименование и смена активного трека геометрию не меняют, поэтому вместо renderTracks
// (он бы ещё раз приблизил карту) обновляем только подписи
function syncLabels() {
  if (!map || !leaflet || isHeatMode.value || isAllTracksMode.value) return

  const entries = drawnTrackEntries()
  const seen = new Set()

  for (const entry of entries) {
    const id = entry.track.id
    if (seen.has(id)) continue

    seen.add(id)

    const existing = labelTooltips.get(id)

    // Трек уже подписан — хватает нового текста и подсветки
    if (existing) {
      existing.setContent(labelText(entry.track))
      existing.getElement()?.classList.toggle(LABEL_ACTIVE_CLASS, entry.active)

      continue
    }

    addLabel(entry)
  }

  // Трек удалили — подпись ему больше не нужна
  for (const [id, tooltip] of labelTooltips) {
    if (seen.has(id)) continue

    tooltip.remove()
    labelTooltips.delete(id)
  }
}

// Состав подписей: меняется при переименовании, удалении и смене активного трека.
// Геометрию здесь не трогаем — она подписям не нужна, а точки пересчитывать дорого
const labelSignature = computed(() =>
  drawnTracks()
    .map((entry) => `${entry.active ? 'active' : 'track'}:${entry.track.id}:${entry.track.name}`)
    .join('\n')
)

watch(labelSignature, syncLabels, { flush: 'post' })

// На мелком масштабе подписи скрыты — через класс на контейнере карты, чтобы не трогать
// каждую подпись по отдельности. Активный трек остаётся подписанным всегда (см. стили)
function updateLabelsVisibility() {
  if (!map) return

  const hidden = map.getZoom() < LABELS_MIN_ZOOM

  map.getContainer().classList.toggle(LABELS_HIDDEN_CLASS, hidden)

  if (hidden) return

  // Пока подписи были скрыты, Leaflet не мог измерить их ширину (offsetWidth = 0)
  // и ставил их неточно — после показа просим пересчитать положение
  for (const tooltip of labelTooltips.values()) tooltip.update()
}

// Тепловой слой строим по точкам своих треков и треков выбранного пользователя;
// если своих треков ещё нет — по показанному треку
function updateHeatLayer() {
  // В режиме линий тепловой слой скрыт — не тратим время на пересчёт точек
  if (!heatLayer || !isHeatMode.value) return

  if (isAllTracksMode.value) {
    heatLayer.setLatLngs(buildHeatPoints(allViewTracks.value))

    return
  }

  // Пока на карте треки другого пользователя, свои точки в тепловой слой не подмешиваем
  const ownTracks = isOtherUserActive.value
    ? []
    : tracks.value.length
      ? tracks.value
      : [selectedTrack.value].filter(Boolean)

  heatLayer.setLatLngs(buildHeatPoints([...ownTracks, ...activeTracks.value]))
}

// Пересчитываем тепловой слой при добавлении и удалении треков
watch(tracks, updateHeatLayer, { flush: 'post' })
watch(activeTracks, updateHeatLayer, { flush: 'post' })
// Запасной вариант — когда список треков пуст, следим за показанным треком
watch(
  selectedTrack,
  () => {
    if (!tracks.value.length) updateHeatLayer()
  },
  { flush: 'post' }
)

// В режиме Heatmap линии не рисуются, поэтому единственный способ показать,
// что именно выбрано, — приблизить карту к точкам этих треков
function fitHeatBounds(tracksToFit) {
  if (!map || !leaflet) return

  const points = buildHeatPoints(tracksToFit)
  if (!points.length) return

  fitBoundsNow(leaflet.latLngBounds(points))
}

// Выбрали трек в списке — приближаем карту к нему, как это делают линии.
// Если карта ещё не создана, fitToTrack запомнит приближение до инициализации
watch(
  selectedTrack,
  (track) => {
    if (track && isHeatMode.value) fitToTrack(track)
  },
  { flush: 'post' }
)

// Клик по пользователю в блоке справа: его точки уже добавились в тепловой слой,
// остаётся показать место, где он ходил (в режиме линий то же делает renderTracks)
watch(
  activeTracks,
  (list) => {
    if (!list.length || !isHeatMode.value) return

    // Открытый чужой трек важнее общего вида: повторная загрузка списка не должна
    // отменять приближение к треку из ссылки или из клика по строке
    const focused = list.find((track) => track.id === otherTrackId.value)

    fitHeatBounds(focused ? [focused] : list)
  },
  { flush: 'post' }
)

// Выбрали или скрыли другого пользователя — свои треки уходят с карты и возвращаются.
// applyViewMode умеет и перерисовать линии, и пересобрать тепловой слой
watch(isOtherUserActive, applyViewMode, { flush: 'post' })

// Вернулись к своим трекам — в режиме Heatmap снова показываем свои точки
watch(
  isOtherUserActive,
  (activeOtherUser) => {
    if (activeOtherUser || !isHeatMode.value) return

    const ownTracks = tracks.value.length ? tracks.value : [selectedTrack.value].filter(Boolean)
    fitHeatBounds(ownTracks)
  },
  { flush: 'post' }
)

// Адрес страницы: открытый трек лежит в /map?track=<id>, трек пользователя из блока справа —
// в /map?user=<id>&track=<id>. Ссылку можно сохранить в закладки или передать другому, и она
// откроет то же самое: подсветку строки и подписи, приближение карты к открытому треку

// Значение параметра из адреса страницы; пустая строка — параметра нет
function routeParam(key) {
  const value = route.query[key]
  const id = Array.isArray(value) ? value[0] : value

  return typeof id === 'string' ? id.trim() : ''
}

// Владелец трека из адреса: пустая строка — свои треки. Публичный профиль пишет
// в ссылку username — переводим его в id по уже загруженному списку пользователей
function routeOwnerId() {
  const raw = routeParam(ROUTE_USER_KEY)
  if (!raw || raw === currentUserId.value) return ''

  const byId = users.value.find((user) => user.id === raw)
  if (byId) return byId.id === currentUserId.value ? '' : byId.id

  const wanted = raw.toLowerCase()
  const byName = users.value.find(
    (user) => String(user.username || '').toLowerCase() === wanted
  )
  if (byName) return byName.id === currentUserId.value ? '' : byName.id

  return raw
}

// Чьи треки искать в адресе: свои или пользователя, выбранного в блоке справа
function routeTracks(ownerId) {
  return ownerId ? activeTracks.value : tracks.value
}

// Треки владельца из адреса просим один раз: битая ссылка не должна повторять запрос
let requestedOwnerId = ''

function requestRouteOwner(ownerId) {
  if (requestedOwnerId === ownerId) return

  requestedOwnerId = ownerId
  showUserTracks({ id: ownerId, username: ownerId })
}

// Открываем то, что записано в адресе. Треки приходят с сервера позже адреса,
// поэтому функцию вызываем ещё и после загрузки списков. fromRoute — адрес только что
// изменился: тогда он главный и может отменить показ чужого пользователя
let hasCheckedInitialRoute = false

function applyRouteTrack({ fromRoute = false } = {}) {
  const ownerId = routeOwnerId()
  const trackId = routeParam(ROUTE_TRACK_KEY)
  const isInitialCheck = !hasCheckedInitialRoute

  hasCheckedInitialRoute = true

  // Ссылка на трек или пользователя главнее обзора всех треков: выходим из него,
  // а onAllTracksModeChange заново вызовет applyRouteTrack уже для треков пользователя.
  // Адрес проверяем при первом открытии и при его изменении: сверка списков после
  // входа в обзор не должна возвращать режим обратно, пока syncRoute не стёр параметры
  if (isAllTracksMode.value) {
    if (!((fromRoute || isInitialCheck) && (ownerId || trackId))) return

    setAllTracksMode(false)

    // На первом вызове watcher режима ещё не подписан (регистрируется ниже),
    // поэтому адрес применяем сразу; при смене адреса это сделает onAllTracksModeChange
    if (!isInitialCheck) return
  }

  // Треки пользователя из адреса ещё грузятся — откроем трек, когда они придут
  if (ownerId && activeUserId.value !== ownerId) {
    requestRouteOwner(ownerId)

    return
  }

  // В адресе своих треков, а на карте чужой пользователь — возвращаемся к своим
  if (fromRoute && !ownerId && isOtherUserActive.value) clearActiveUser()

  const track = trackId
    ? routeTracks(ownerId).find((item) => item.id === trackId)
    : null

  // Трек удалён, чужой или список ещё не загрузился — ничего не меняем и ждём
  if (trackId && !track) return

  // Параметр убрали — открытых треков больше нет (адрес здесь главный)
  if (!track) {
    if (selectedId.value) selectTrack(null)
    if (otherTrackId.value) otherTrackId.value = null

    return
  }

  if (ownerId) {
    if (otherTrackId.value !== track.id) focusOtherTrack(track)

    return
  }

  if (selectedId.value === track.id) return

  // Приближение выполнит renderTracks (линии) или подписка на выбранный трек (Heatmap):
  // и в том, и в другом случае карта показывает открытый трек крупно
  selectTrack(track.id)
}

// Что открыто сейчас: свой трек или треки пользователя из блока справа
function openedState() {
  if (isAllTracksMode.value) return { ownerId: '', trackId: '' }
  if (isOtherUserActive.value) {
    return { ownerId: activeUserId.value ?? '', trackId: otherTrackId.value ?? '' }
  }

  return { ownerId: '', trackId: selectedId.value ?? '' }
}

// Переносим открытое в адрес, чтобы ссылка вела на него. replace: перебор треков
// не должен забивать историю браузера записями на каждый клик
function syncRoute() {
  const { ownerId, trackId } = openedState()
  const query = { ...route.query }

  if (ownerId) query[ROUTE_USER_KEY] = ownerId
  else delete query[ROUTE_USER_KEY]

  if (trackId) query[ROUTE_TRACK_KEY] = trackId
  else delete query[ROUTE_TRACK_KEY]

  const sameState =
    (query[ROUTE_USER_KEY] ?? '') === routeParam(ROUTE_USER_KEY) &&
    (query[ROUTE_TRACK_KEY] ?? '') === routeParam(ROUTE_TRACK_KEY)

  if (sameState) return

  router.replace({ query })
}

// Сменили или скрыли пользователя в блоке справа — подсвеченный трек из прежнего списка
// не актуален. Клик по имени показывает весь список треков, а не один трек, поэтому трек
// прежнего владельца (или свой открытый) из адреса убираем: остаётся только владелец
// (/map?user=<id>), а возврат к своим трекам чистит адрес целиком. Запрос из самого адреса
// (/map?user=<id>&track=<id>) адрес не трогает — иначе трек из ссылки не открылся бы
watch(activeUserId, (id) => {
  otherTrackId.value = null

  // Выбрали пользователя в блоке справа — возвращаемся из обзора всех треков
  if (id && isAllTracksMode.value) setAllTracksMode(false)

  if (id !== routeOwnerId()) syncRoute()
})

// Адрес поправили вручную или вернулись кнопкой «назад» — открываем трек оттуда
watch(
  () => [routeOwnerId(), routeParam(ROUTE_TRACK_KEY)].join('|'),
  () => applyRouteTrack({ fromRoute: true }),
  { flush: 'post' }
)

// Свои треки загрузились позже адреса. flush: 'post' — renderTracks, подписанный выше,
// отработает первым, и приближение к треку из ссылки не потеряется
watch(tracks, () => applyRouteTrack(), { flush: 'post' })

// Пришли треки пользователя из адреса (или их не отдали) — пробуем открыть трек снова
watch(activeTracks, () => applyRouteTrack(), { flush: 'post' })

// Вошли или вышли — id в адресе мог стать «своим», а неудачный запрос стоит повторить
watch(currentUserId, () => {
  requestedOwnerId = ''
  applyRouteTrack()
})

// Треки могли быть уже загружены (возврат на страницу) — открываем трек из адреса сразу
applyRouteTrack()

// Сохранённый вид читаем только на клиенте: localStorage недоступен на сервере
function readViewMode() {
  readStoredViewMode()
}

// Показываем либо линии треков, либо тепловую карту
function applyViewMode() {
  if (!map || !leaflet) return

  if (isHeatMode.value) {
    clearLayers()
    if (heatLayer && !map.hasLayer(heatLayer)) heatLayer.addTo(map)
    updateHeatLayer()
  } else {
    if (heatLayer) heatLayer.remove()
    renderTracks()
  }

  // Переключатель занимает место над картой, поэтому размер карты мог измениться
  map.invalidateSize()
}

// Вид могли сменить не только на этой карте, но и в 3D-обзоре — следуем за состоянием
watch(viewMode, () => applyViewMode(), { flush: 'post' })

// Переключатель видов: он же третий пункт «3D все треки» — это уже другой режим
// страницы, поэтому о нём сообщаем наверх событием, а не меняем вид карты
const switcherMode = computed(() => (isHeatMode.value ? VIEW_HEAT : VIEW_TRACKS))

function onViewModeChange(next) {
  if (next === VIEW_3D_TRACKS) {
    emit('open-3d')

    return
  }

  setViewMode(next)
}

// Свой трек, только что загруженный или нарисованный, должен быть виден: из обзора
// всех треков возвращаемся к своим. Выход асинхронный (watch на режим), поэтому
// выбор нового трека ставим после него
async function leaveAllTracksForOwnTrack(id) {
  if (!isAllTracksMode.value) return

  clearActiveUser()
  setAllTracksMode(false)
  await nextTick()
  selectTrack(id)
}

// Сохранили файлы на сервер: useTracks уже показал первый загруженный трек, а
// ссылка в адресе должна вести на него — как при открытии трека из списка
async function onDraftsSave() {
  const { added } = await saveDrafts()

  if (!added.length) return

  await leaveAllTracksForOwnTrack(added[0].id)
  syncRoute()
}

// Приближаем карту к одному треку: в режиме линий по сегментам, в Heatmap по точкам
function fitToTrack(track) {
  // Карта ещё не создана — приблизимся сразу после инициализации (см. onMounted)
  if (!map || !leaflet) {
    pendingFitTrack = track

    return
  }

  if (isHeatMode.value) {
    fitHeatBounds([track])

    return
  }

  const latLngs = toLatLngSegments(track.segments).flat()
  if (!latLngs.length) return

  // Вершины рядом входят в охват: вершина стоит в стороне от линии, и без неё
  // подпись вершины осталась бы за краем кадра
  fitBoundsNow(leaflet.latLngBounds([...latLngs, ...summitLatLngPoints(track.summits)]))
}

// Другой пользователь: все его треки уже на карте, поэтому клик по строке просто
// приближает карту к выбранному
function focusOtherTrack(track) {
  otherTrackId.value = track.id
  fitToTrack(track)
}

// Клик по треку — по строке списка или по его линии на карте: свой трек выбираем
// и приближаем к нему карту, к чужому — приближаем и записываем владельца в адрес
function onTrackClick(track) {
  // В обзоре всех треков открываем выбранный трек для просмотра и приближаем карту
  if (isAllTracksMode.value) {
    allTrackId.value = track.id
    fitToTrack(track)

    return
  }

  if (isOtherUserActive.value) {
    focusOtherTrack(track)
    syncRoute()

    return
  }

  const alreadySelected = selectedId.value === track.id

  selectTrack(track.id)

  if (selectedId.value !== track.id) return

  // Открытый трек попадает в адрес страницы: ссылкой можно поделиться
  syncRoute()

  // При смене трека карту приблизит renderTracks (он показывает открытый трек крупно).
  // Повторный клик по уже выбранному треку состояние не меняет — приближаем здесь
  if (alreadySelected) fitToTrack(track)
}

// Клик по строке списка: трек открывается и — на телефоне — шторка списка
// сворачивается, ровно как по кнопке «Треки» в нижней строке: остаются карта
// и график высоты. Вернуть список можно той же кнопкой
function onListedTrackClick(track) {
  openListedTrack(track)

  if (isNarrowLayout()) closeMobileSheet('tracks')
}

// Клик по строке панели: без поиска — обычный выбор трека, в результатах поиска —
// ещё и переход к владельцу. Карта рисует одного человека за раз, поэтому чужой трек
// открывается тем же путём, что и ссылка /map?user=<id>&track=<id>: загрузятся треки
// владельца, а карта приблизится к найденному. Свой трек — обычный выбор
function openListedTrack(track) {
  if (!isSearchActive.value) {
    onTrackClick(track)

    return
  }

  // Найденный трек открывается у своего владельца — обзор всех треков уступает
  if (isAllTracksMode.value) setAllTracksMode(false)

  const ownerId = track.ownerId ?? ''

  if (!ownerId || ownerId === currentUserId.value) {
    // Чужой пользователь уходит с карты: открывается свой трек
    if (isOtherUserActive.value) clearActiveUser()

    onTrackClick(track)

    return
  }

  // Прошлый неудачный запрос не должен мешать: владельца из адреса просим заново.
  // Дальше адрес главный — по нему загрузятся треки владельца, а трек подсветится
  if (activeUserId.value !== ownerId) requestedOwnerId = ''

  router.replace({
    query: { ...route.query, [ROUTE_USER_KEY]: ownerId, [ROUTE_TRACK_KEY]: track.id }
  })
}

// Заявка, подтверждение или выход из участников: свой список треков мог
// измениться (появилась заявка или трек пропал), поэтому перечитываем его.
// Число треков в списке пользователей тоже могло измениться — обновляем и его
async function onParticipationChanged() {
  await Promise.all([loadTracks(), loadUsers()])
}

// Переименование прямо в списке: имя сохраняет сервер (useTracks), в списке меняется
// только строка — линия, выделение и вид карты остаются прежними, подписи обновит
// syncLabels по labelSignature
async function onRenameTrack({ id, name }) {
  renamingId.value = id

  try {
    await renameTrack(id, name)
  } finally {
    renamingId.value = null
  }
}

// Название открытого трека правится прямо под картой — тем же приёмом, что и строка
// списка: текст превращается в поле ввода, Enter сохраняет, Esc отменяет. Сохраняет
// сервер через onRenameTrack, поэтому обе точки правки ведут себя одинаково
const isOpenTrackRenaming = ref(false)
const openTrackNameDraft = ref('')
const openTrackNameInput = ref(null)
// Запрос уже отправлен: поле закроется, когда сервер ответит (см. watch ниже)
let openTrackRenameSent = false

function startOpenTrackRename() {
  const track = profileTrack.value

  // Чужие треки не правим: карандаша у них и нет, но проверка не помешает
  if (!track || !canManageOpenTrack.value) return

  openTrackRenameSent = false
  isOpenTrackRenaming.value = true
  openTrackNameDraft.value = track.name

  // Поле появляется на следующем кадре — фокус ставим после обновления разметки,
  // а текст выделяем, чтобы новое имя можно было набрать сразу
  nextTick(() => {
    openTrackNameInput.value?.focus()
    openTrackNameInput.value?.select()
  })
}

function cancelOpenTrackRename() {
  openTrackRenameSent = false
  isOpenTrackRenaming.value = false
  openTrackNameDraft.value = ''
}

// Пустое название сервер не примет, поэтому проверяем здесь же; неизменённое имя
// просто закрывает поле, без запроса
function submitOpenTrackRename() {
  const track = profileTrack.value

  if (!track) return cancelOpenTrackRename()
  if (renamingId.value === track.id) return

  const name = openTrackNameDraft.value.trim()

  if (!name) return

  if (name === track.name) return cancelOpenTrackRename()

  openTrackRenameSent = true
  onRenameTrack({ id: track.id, name })
}

// Сервер ответил (или отказал) — поле закрываем в любом случае. Об ошибке сообщает
// общий блок сообщений трека, название при отказе остаётся прежним
watch(renamingId, (value) => {
  if (!value && openTrackRenameSent) cancelOpenTrackRename()
})

// Открыли другой трек — незаконченная правка прежнего названия не остаётся висеть
watch(
  () => profileTrack.value?.id,
  () => cancelOpenTrackRename()
)

// Переносим треки, оставшиеся в localStorage от прошлой версии
async function onMigrateLegacyTracks() {
  errorMessage.value = ''

  const { added, failed } = await migrateLegacyTracks()

  if (failed) {
    errorMessage.value = `Перенесено ${added}, осталось в браузере: ${failed}`
  }

  // Перенесённые треки могли выбраться на карте — адрес страницы догоняет
  syncRoute()
}

// Полный экран карты в режимах «Треки» и «Heatmap»: как и в 3D-обзоре, это
// position: fixed, а не Fullscreen API. Карта занимает всё окно, нижние шторки
// и панели скрываются, а страница под картой не прокручивается
function setFullscreen(value) {
  const next = Boolean(value)

  if (next === isFullscreen.value) return

  if (next) {
    previousFullscreenOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeMobileSheet()
  } else {
    document.body.style.overflow = previousFullscreenOverflow
  }

  isFullscreen.value = next

  // Площадь карты изменилась, и фокус переезжает на кнопку нового режима
  nextTick(() => {
    map?.invalidateSize()
    ;(next ? fsExitEl.value : fsOpenEl.value)?.focus({ preventScroll: true })
  })
}

// Escape выходит из полного экрана. Открытые поверх редакторы и панели
// закрываются первыми, поэтому им Escape не перехватываем
function onFullscreenKeydown(event) {
  if (event.key !== 'Escape' || !isFullscreen.value) return
  if (
    photoEditorPhoto.value ||
    lightboxPhoto.value ||
    commentPanel.value ||
    editorTrack.value ||
    splitTrackSource.value ||
    is3dOpen.value
  ) {
    return
  }

  setFullscreen(false)
}

onMounted(async () => {
  window.addEventListener('keydown', onFullscreenKeydown)

  // Сохранённые режимы читаем до инициализации карты, чтобы сразу показать нужный слой
  readViewMode()
  readStoredPhotoVisibility()
  readStoredSummitVisibility()

  // Leaflet обращается к window при импорте, поэтому грузим его только на клиенте
  const L = (await import('leaflet')).default

  if (!mapEl.value) return

  leaflet = L
  map = L.map(mapEl.value, {
    center: ELBRUS_CENTER,
    zoom: DEFAULT_ZOOM,
    zoomControl: true
  })
  map.attributionControl.setPrefix(false)

  // Подписи треков показываем только на крупном масштабе — следим за zoom карты
  map.on('zoomend', updateLabelsVisibility)
  // Карта сдвинулась или изменился масштаб — запрашиваем треки новой видимой
  // области (запрос отложенный, лишние запросы отменяются)
  map.on('moveend', queryAllTracks)
  // То же место нужно 3D-обзору при переключении вида — и после каждого движения карты
  saveMapHandoff()
  map.on('moveend', saveMapHandoff)
  updateLabelsVisibility()

  L.tileLayer(OSM_URL, {
    maxZoom: 19,
    attribution: OSM_ATTRIBUTION
  }).addTo(map)

  // Плагин теплового слоя тоже грузим только на клиенте и после leaflet,
  // иначе он обратится к window при импорте
  const { HeatLayer } = await import('leaflet.heat')
  // Слой создаём всегда, а на карту добавляем только в режиме Heatmap
  heatLayer = new HeatLayer([], HEAT_OPTIONS)

  // Фото пользователя: маркеры появятся, когда придёт ответ (см. watch выше)
  loadPhotos()

  // Рисуем то, что выбрано переключателем: линии трека или тепловую карту
  applyViewMode()

  // Режим всех треков был включён до создания карты — грузим текущую видимую область
  if (isAllTracksMode.value) {
    const view = currentMapView()
    if (view) activateAllTracks(view)
  }

  // Фото могли загрузиться раньше карты (возврат на страницу из 3D-обзора) —
  // тогда watcher на список уже не сработает, поэтому рисуем маркеры здесь
  renderPhotoMarkers()
  renderCommentMarkers()
  loadSummaryForPhotos(mapPhotos.value)
  if (profileTrack.value?.id) loadSummary(profileTrack.value.id)

  // Ссылка на трек могла открыться раньше карты: приближаемся к нему уже на готовой
  if (pendingFitTrack) {
    const track = pendingFitTrack

    pendingFitTrack = null
    fitToTrack(track)
  }
})

// Переключение «Треки пользователя / Все треки»: вход в обзор грузит видимую
// область и чистит адрес от трека, выход возвращает обычные треки (или трек из ссылки)
function onAllTracksModeChange(active) {
  clearAllHover()

  if (active) {
    // Выбранного человека запоминаем: возврат к «Трекам пользователя» покажет его снова
    suspendActiveUser()
    if (selectedId.value) selectTrack(null)
    otherTrackId.value = null
    allTrackId.value = null
    // Обзор всех треков в адресе не привязан к одному треку: старые параметры
    // убираем, чтобы перезагрузка открыла тот же обзор, а не прежний трек
    syncRoute()

    if (map) {
      const view = currentMapView()
      if (view) activateAllTracks(view)
    }
  } else {
    deactivateAllTracks()
    allTrackId.value = null

    // Вернулись к трекам пользователя: показываем треки того, кого смотрели до входа
    // в обзор всех. Если в адресе указан владелец или свой трек, главный — адрес:
    // запрос владельца сбрасываем, а запомненного человека не восстанавливаем
    const rememberedId = takeRememberedUserId()
    const addressOwnerId = routeOwnerId()
    const addressTrackId = routeParam(ROUTE_TRACK_KEY)

    if (addressOwnerId) requestedOwnerId = ''

    if (rememberedId && !addressOwnerId && !addressTrackId) {
      showUserTracks({ id: rememberedId })
    }

    applyRouteTrack()
  }

  renderTracks()
  renderPhotoMarkers()
  updateHeatLayer()
}

watch(isAllTracksMode, onAllTracksModeChange, { flush: 'post' })

onBeforeUnmount(() => {
  clearLayers()
  clearPhotoMarkers()
  clearCommentMarkers()
  closeLineCommentPopup()
  window.removeEventListener('keydown', onFullscreenKeydown)

  // Полный экран могли закрыть не мы: страница не должна остаться заблокированной
  if (isFullscreen.value) document.body.style.overflow = previousFullscreenOverflow

  if (searchTimer) {
    clearTimeout(searchTimer)
    searchTimer = null
  }

  if (heatLayer) {
    heatLayer.remove()
    heatLayer = null
  }

  if (map) {
    map.remove()
    map = null
    leaflet = null
  }
})
</script>

<template>
  <div class="track-map" :class="{ 'track-map--fullscreen': isFullscreen }">
    <div class="track-map__toolbar">
      <button
        type="button"
        class="track-map__action track-map__action--primary"
        :disabled="isParsing || isUploading || authRequired"
        :title="authRequired ? 'Войдите, чтобы загружать треки' : undefined"
        @click="openFileDialog(fileInputEl)"
      >
        {{ uploadButtonLabel }}
      </button>
      <input
        ref="fileInputEl"
        class="track-map__input"
        type="file"
        accept=".gpx,application/gpx+xml"
        multiple
        @change="onFileChange"
      >
      <!-- Второй путь добавить трек: нарисовать его вручную в том же редакторе,
           что и правка точек, — файл для этого не нужен -->
      <button
        type="button"
        class="track-map__action"
        :disabled="authRequired"
        :title="authRequired ? 'Войдите, чтобы создавать треки' : undefined"
        @click="openNewTrackEditor"
      >
        Создать трек
      </button>
      <!-- Переключатель видов и полный экран прижаты вправо одной группой -->
      <div class="track-map__toolbar-right">
        <!-- Вид карты: линии треков, тепловая карта или обзор всех треков в 3D -->
        <MapViewModes
          class="track-map__modes"
          :mode="switcherMode"
          @change="onViewModeChange"
        />

        <!-- Карта во весь экран: 2D и Heatmap растягиваются на всё окно, как 3D-обзор.
             Выход — кнопка на самой карте и Escape, поэтому здесь её нет -->
        <button
          v-if="!isFullscreen"
          ref="fsOpenEl"
          type="button"
          class="track-map__icon-button"
          title="Открыть карту во весь экран"
          aria-label="Открыть карту во весь экран"
          @click="setFullscreen(true)"
        >
          <svg class="track-map__icon" viewBox="0 0 24 24" aria-hidden="true">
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

    <!-- Гость: подсказка стоит над картой, под кнопками. Под картой её не видно —
         карта с профилем высоты занимают весь первый экран.
         Ссылка «Войти» возвращает обратно на тот же адрес с открытым треком -->
    <p v-if="authRequired" class="track-map__notice">
      Треки и фото можно смотреть без входа: выберите пользователя в блоке
      «Пользователи» или откройте ссылку на трек. Загружать свои треки и фотографии
      можно после входа.
      <NuxtLink class="track-map__link" :to="{ path: '/login', query: route.query }">
        Войти
      </NuxtLink>
    </p>

    <!-- Черновики выбранных файлов и ошибка чтения: кнопка и панель — на месте,
         логика общая с 3D-обзором (composables/useTrackUpload.js) -->
    <p v-if="uploadError" class="track-map__error" role="alert">{{ uploadError }}</p>

    <TrackDrafts
      v-if="drafts.length"
      :drafts="drafts"
      :is-saving="isUploading"
      @rename="onDraftRename"
      @date="onDraftDate"
      @save="onDraftsSave"
      @cancel="cancelDrafts"
    />

    <!-- Карта с профилем слева, список треков — вертикальной панелью справа,
         как в 3D-обзоре (components/AllTracks3D.vue) -->
    <div class="track-map__body">
      <div class="track-map__main">
        <div class="track-map__canvas-wrap">
          <div ref="mapEl" class="track-map__canvas" />

          <!-- Фото и вершины скрывают и показывают общими свитчерами: они же действуют
               в 3D-видах. Свитчеры видны всегда, даже когда снимков или вершин сейчас
               нет: выбор общий для карт. Оба — одной группой справа сверху -->
          <div class="track-map__switches">
            <PhotoVisibilitySwitch variant="floating" />
            <SummitVisibilitySwitch variant="floating" />
          </div>

          <!-- Выход из полного экрана — на самой карте, справа сверху -->
          <button
            v-if="isFullscreen"
            ref="fsExitEl"
            type="button"
            class="track-map__fs-exit"
            title="Выйти из полного экрана (Esc)"
            aria-label="Выйти из полного экрана"
            @click="setFullscreen(false)"
          >
            <svg class="track-map__icon" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span class="track-map__fs-exit-label">Выйти из полного экрана</span>
          </button>
        </div>

        <!-- Состояние обзора всех треков: загрузка, ошибка с повтором, подсказка
             приблизить карту и счётчик показанных треков из найденных в области.
             Когда показаны все найденные, панель не выводится -->
        <div v-if="allStatusVisible" class="track-map__all-status">
          <span v-if="isAllTracksLoading">Загружаем треки…</span>
          <template v-else-if="allTracksError">
            <span class="track-map__all-status-error" role="alert">{{ allTracksError }}</span>
            <button type="button" class="track-map__all-retry" @click="retryAllTracks">
              Повторить
            </button>
          </template>
          <span v-else-if="isAllZoomTooLow">
            Приблизьте карту, чтобы увидеть треки всех пользователей (масштаб
            {{ allTracksMinZoom }} и крупнее)
          </span>
          <span v-else>
            Показано {{ allViewTracks.length }} из {{ allTracksTotal }}
            <template v-if="allTracksTruncated">
              — приблизьте карту, чтобы увидеть остальные
            </template>
          </span>
        </div>

        <!-- Всё, что стоит под картой, — в отдельной прокручиваемой области: колонка
             карты занимает ровно высоту экрана (pages/index.vue), и на невысоких окнах
             профиль, статистика и фото в сумме выше неё — без прокрутки блок фото
             уходил за нижний край страницы -->
        <div class="track-map__details">
          <!-- Открытый трек и его название: рядом с названием — карандаш, как в строке
               списка (components/TrackList.vue). Правка идёт там же на месте: строка
               превращается в поле ввода, Enter сохраняет, Esc отменяет -->
          <div v-if="profileTrack" class="track-map__tools">
            <form
              v-if="isOpenTrackRenaming"
              class="track-map__rename"
              @submit.prevent="submitOpenTrackRename"
            >
              <input
                ref="openTrackNameInput"
                v-model="openTrackNameDraft"
                class="track-map__rename-input"
                type="text"
                autocomplete="off"
                maxlength="120"
                :aria-label="`Название трека ${profileTrack.name}`"
                :disabled="renamingId === profileTrack.id"
                @keydown.esc.prevent="cancelOpenTrackRename"
              >
              <button
                type="submit"
                class="track-map__rename-save"
                :disabled="renamingId === profileTrack.id || !openTrackNameDraft.trim()"
                aria-label="Сохранить название"
                title="Сохранить"
              >
                ОК
              </button>
              <button
                type="button"
                class="track-map__rename-cancel"
                :disabled="renamingId === profileTrack.id"
                aria-label="Отменить переименование"
                title="Отменить"
                @click="cancelOpenTrackRename"
              >
                ✕
              </button>
            </form>
            <template v-else>
              <!-- Имя и карандаш — одним блоком: карандаш стоит сразу за названием,
                   а не уезжает к правому краю строки -->
              <span class="track-map__track-head">
                <NuxtLink
                  class="track-map__track-name"
                  :to="trackPageLink(profileTrack)"
                  :title="`Открыть страницу трека ${profileTrack.name}`"
                  :aria-label="`Открыть страницу трека ${profileTrack.name}`"
                >
                  {{ profileTrack.name }}
                </NuxtLink>
                <NuxtLink
                  v-if="(isAllTracksMode || isOtherUserActive) && profileTrack.ownerName && profileTrack.ownerUsername && !profileTrack.ownerProfileHidden"
                  class="track-map__all-owner"
                  :to="`/u/${encodeURIComponent(profileTrack.ownerUsername)}`"
                  :title="`Открыть профиль ${profileTrack.ownerName}`"
                  :aria-label="`Открыть профиль ${profileTrack.ownerName}`"
                >
                  {{ profileTrack.ownerName }}
                </NuxtLink>
                <button
                  v-else-if="(isAllTracksMode || isOtherUserActive) && profileTrack.ownerName && !profileTrack.ownerProfileHidden"
                  type="button"
                  class="track-map__all-owner"
                  :title="`Открыть треки пользователя ${profileTrack.ownerName}`"
                  :aria-label="`Открыть треки пользователя ${profileTrack.ownerName}`"
                  @click="openOwnerTracks(profileTrack)"
                >
                  {{ profileTrack.ownerName }}
                </button>
                <span
                  v-else-if="(isAllTracksMode || isOtherUserActive) && profileTrack.ownerName"
                  class="track-map__all-owner"
                >
                  {{ profileTrack.ownerName }}
                </span>
                <!-- Чужие треки не переименовываем: карандаш только у своих -->
                <button
                  v-if="canManageOpenTrack"
                  type="button"
                  class="track-map__track-rename"
                  :aria-label="`Переименовать трек ${profileTrack.name}`"
                  title="Переименовать"
                  @click="startOpenTrackRename"
                >
                  <svg
                    class="track-map__track-rename-icon"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      d="M4 20h4L19.5 8.5a2.8 2.8 0 0 0-4-4L4 16v4Z"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              </span>
              <!-- Редактор точек и разделение открытого трека: кнопки стоят под
                   картой, трек берётся открытый на карте -->
              <span
                v-if="canManageOpenTrack && profileTrack.segments?.length"
                class="track-map__track-actions"
              >
                <button
                  type="button"
                  class="track-map__button track-map__button--edit"
                  :aria-label="`Разделить трек ${profileTrack.name}`"
                  title="Разделить трек"
                  @click="openTrackSplit(profileTrack)"
                >
                  <svg class="track-map__button-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                    />
                    <circle
                      cx="5"
                      cy="19"
                      r="2.2"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                    />
                    <circle
                      cx="19"
                      cy="19"
                      r="2.2"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                    />
                  </svg>
                  Разделить
                </button>
                <button
                  type="button"
                  class="track-map__button track-map__button--edit"
                  :aria-label="`Редактировать трек ${profileTrack.name}`"
                  title="Редактировать трек"
                  @click="openTrackEditor(profileTrack)"
                >
                  <svg class="track-map__button-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M3.5 17.5 9 11l4.5 3.5L20.5 6"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                    <circle cx="3.5" cy="17.5" r="1.9" fill="currentColor" />
                    <circle cx="9" cy="11" r="1.9" fill="currentColor" />
                    <circle cx="13.5" cy="14.5" r="1.9" fill="currentColor" />
                    <circle cx="20.5" cy="6" r="1.9" fill="currentColor" />
                  </svg>
                  Редактировать
                </button>
              </span>
            </template>
            <TrackParticipants
              :track="profileTrack"
              @changed="onParticipationChanged"
              @open-owner="openOwnerTracks"
            />
          </div>

          <!-- Профиль высоты открытого трека — своего или чужого: под картой, с маркером
               точки на карте. В обзоре всех треков сегменты — догруженные точки
               выбранного трека (в bbox-ответе высоты нет). Без загруженных точек графика
               нет (иначе на миг мелькало бы «нет высоты») -->
          <ElevationProfile
            v-if="profileTrack && profileSegments.length"
            ref="profileEl"
            :key="profileTrack.id"
            :segments="profileSegments"
            :comment-markers="openPointMarkers"
            @hover="onProfileHover"
            @leave="clearProfileMarker"
            @comment-click="onProfileCommentClick"
          />

          <p v-if="isLoadingList" class="track-map__notice">Загружаем треки с сервера…</p>

          <div v-if="legacyTracks.length && !authRequired" class="track-map__migration">
            <p class="track-map__migration-text">
              В браузере остались треки прошлой версии: {{ legacyTracks.length }}. Перенесите их
              на сервер, иначе они останутся только в этом браузере.
            </p>
            <button
              type="button"
              class="track-map__button"
              :disabled="isMigrating || isUploading"
              @click="onMigrateLegacyTracks"
            >
              {{ isMigrating ? 'Переносим…' : 'Загрузить на сервер' }}
            </button>
          </div>

          <p v-if="errorMessage" class="track-map__error" role="alert">{{ errorMessage }}</p>
          <p v-if="tracksError" class="track-map__error" role="alert">{{ tracksError }}</p>

          <!-- Статистика своего трека: пока на карте чужой пользователь, своего трека там нет -->
          <template v-if="selectedTrack && !isOtherUserActive">
            <dl class="track-map__stats">
              <!-- Дату похода не показываем, только если её нет совсем (старый трек без createdAt) -->
              <div v-if="formatTrackDate(selectedTrack)" class="track-map__stat">
                <dt>Дата похода</dt>
                <dd>{{ formatTrackDate(selectedTrack) }}</dd>
              </div>
              <div class="track-map__stat">
                <dt>Длина трека</dt>
                <dd>{{ formatDistance(selectedTrack.distanceKm) }}</dd>
              </div>
              <div class="track-map__stat">
                <dt>Набор высоты</dt>
                <dd>{{ formatAscent(selectedTrack.ascentM) }}</dd>
              </div>
              <div
                v-if="
                  selectedTrack.difficultyLevel ||
                  selectedTrack.difficultyStatus === 'error' ||
                  selectedTrack.difficultyStatus === null ||
                  selectedTrack.difficultyStatus === undefined
                "
                class="track-map__stat"
              >
                <dt>Сложность</dt>
                <dd><DifficultyBadge :track="selectedTrack" /></dd>
              </div>
              <div class="track-map__stat">
                <dt>Время в движении</dt>
                <dd>{{ formatMovingTime(selectedTrack) }}</dd>
              </div>
              <div class="track-map__stat">
                <dt>Калории</dt>
                <!-- Без веса в профиле калории не считаются: вместо числа — ссылка на профиль -->
                <dd v-if="formatKcal(selectedTrack)" class="track-map__kcal" :title="KCAL_HINT">
                  {{ formatKcal(selectedTrack) }}
                </dd>
                <dd v-else>
                  <NuxtLink class="track-map__link" to="/settings/profile">Укажите вес в профиле</NuxtLink>
                </dd>
              </div>
            </dl>
          </template>

          <!-- Фото трека: сетка превью, подпись, удаление и «Показать на карте» -->
          <TrackPhotos
            v-if="selectedTrack && !isOtherUserActive"
            :track-id="selectedTrack.id"
            @show-on-map="focusPhoto"
          />
        </div>
      </div>

      <!-- Список треков: тот же блок, что и в 3D-обзоре (components/TrackList.vue),
           вертикальной панелью сбоку от карты. На узких экранах уходит под карту,
           прокручивается сам и сворачивается в кнопку-строку после выбора трека -->
      <div
        v-if="isPanelVisible"
        class="track-map__list-shell"
        :class="{ 'track-map__list-shell--collapsed': isTrackListCollapsed }"
      >
        <button
          type="button"
          class="track-map__list-toggle"
          :class="{ 'track-map__list-toggle--active': !isTrackListCollapsed }"
          :aria-expanded="!isTrackListCollapsed"
          :title="listedTracksTitle"
          @click="toggleTrackList"
        >
          <span class="track-map__list-toggle-title">Треки</span>
          <span class="track-map__list-toggle-count">{{ listedTracks.length }}</span>
        </button>

        <TrackList
          class="track-map__tracks-side"
          :title="listedTracksTitle"
          :groups="listedTrackGroups"
          :show-group-titles="showListedTrackYears"
          :active-id="activeListId"
          :show-owners="true"
          :renameable="canEditListTracks"
          :renaming-id="renamingId"
          :downloadable="true"
          :empty-text="listedTracksEmptyText"
          closable
          @select="onListedTrackClick"
          @rename="onRenameTrack"
          @download="downloadTrack"
          @open-owner="openOwnerTracks"
          @close="closeMobileSheet('tracks')"
        >
          <!-- Поиск по названию среди треков всех пользователей: поле видно всегда,
               найденное показывается вместо своего списка, у чужих строк — имя владельца.
               Гостю поле не нужно: поиск по всей базе открыт только после входа -->
          <template #top>
            <template v-if="canSearchTracks">
              <input
                v-model="searchQuery"
                class="track-map__search"
                type="search"
                placeholder="Поиск по названию (все пользователи)"
                aria-label="Поиск трека по названию среди всех пользователей"
              >
              <p v-if="searchError" class="track-map__error" role="alert">{{ searchError }}</p>
            </template>
            <TrackFilters
              v-model:levels="difficultyFilter"
              v-model:sort="listSort"
            />
          </template>
  
          <template #footer>
            <!-- Сводка по всем трекам списка: километры, набор высоты и калории,
                 а в раскрывающемся блоке — те же числа по годам. Считается по тем
                 трекам, что сейчас в списке (свои, выбранного пользователя или
                 найденные поиском) -->
            <TrackStats :tracks="listedTracks" />
            <!-- Найдено больше, чем сервер отдал в список: так и пишем -->
            <p v-if="isSearchTruncated" class="track-map__list-hint">
              Показаны первые {{ searchResults.length }} из {{ searchTotal }} найденных.
            </p>
            <!-- Калорий нет ни у одной карточки: без веса в профиле их не посчитать.
                 Гостю подсказка не нужна: веса у него нет, а профиль — после входа -->
            <p
              v-if="!authRequired && !weightKg && !(selectedTrack && !isOtherUserActive)"
              class="track-map__kcal-hint"
            >
              Калории не считаются —
              <NuxtLink class="track-map__link" to="/settings/profile">Укажите вес в профиле</NuxtLink>
            </p>
          </template>
        </TrackList>
      </div>
    </div>

    <!-- 3D-вид: maplibre-gl грузится динамически, поэтому компонент — только на клиенте -->
    <ClientOnly>
      <Track3D
        v-if="is3dOpen && profileTrack"
        :track-id="profileTrack.id"
        :segments="profileTrack.segments ?? []"
        :name="profileTrack.name"
        :photos="selectedPhotos"
        :summits="profileTrack.summits ?? []"
        @close="is3dOpen = false"
      />
    </ClientOnly>

    <!-- Редактор трека: свои точки на Leaflet, полноэкранный слой поверх страницы.
         leaflet грузится динамически уже внутри компонента — здесь тоже только клиент -->
    <ClientOnly>
      <TrackEditor
        v-if="editorTrack"
        :track-id="editorTrack.id"
        :track-name="editorTrack.name"
        @close="closeTrackEditor"
        @saved="onTrackEdited"
      />
    </ClientOnly>

    <!-- Разделение трека: карта и профиль высоты с точками разреза. Leaflet
         грузится динамически внутри компонента — здесь тоже только клиент -->
    <ClientOnly>
      <TrackSplit
        v-if="splitTrackSource"
        :track-id="splitTrackSource.id"
        :track-name="splitTrackSource.name"
        @close="closeTrackSplit"
        @split="onTrackSplit"
      />
    </ClientOnly>

    <!-- Редактор фото: превью, подпись и место съёмки на карте места. Открывается
         кнопкой «Редактировать фото» в попапе маркера; Leaflet внутри карты места
         грузится динамически, поэтому компонент — только на клиенте -->
    <ClientOnly>
      <PhotoEditor
        v-if="photoEditorPhoto"
        :photo="photoEditorPhoto"
        @close="closePhotoEditor"
        @saved="onPhotoSaved"
      />
    </ClientOnly>

    <!-- Лайтбокс фото с комментариями рядом — тот же компонент, что в 3D-режиме
         и на странице трека. Лента — снимки трека открытого фото -->
    <PhotoLightbox
      v-if="lightboxPhoto"
      v-model:photo="lightboxPhoto"
      :photos="lightboxPhotos"
      @close="lightboxPhoto = null"
    />

    <!-- Панель обсуждения точки (маркера или точки на линии).
         Фокус-ловушка и Esc внутри компонента, поэтому в ClientOnly — там есть DOM -->
    <ClientOnly>
      <CommentPanel
        v-if="commentPanel"
        :key="commentPanelKey"
        :track-id="commentPanel.trackId"
        :target-type="commentPanel.targetType"
        :photo-id="commentPanel.photoId ?? ''"
        :point-key="commentPanel.pointKey ?? ''"
        :lat="commentPanel.lat ?? null"
        :lon="commentPanel.lon ?? null"
        :distance-m="commentPanel.distanceM ?? null"
        :photo="commentPanel.photo ?? null"
        @close="closeCommentPanel"
        @changed="onCommentsChanged"
      />
    </ClientOnly>
  </div>
</template>

<style scoped>
.track-map {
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

.track-map__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

/* Переключатель видов и кнопка полного экрана прижаты вправо одной группой */
.track-map__toolbar-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.track-map__all-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: var(--r);
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 13px;
  line-height: 1.35;
}

.track-map__all-status-error {
  color: var(--danger);
}

.track-map__all-retry {
  padding: 5px 12px;
  border: 2px solid color-mix(in srgb, var(--night) 22%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.track-map__all-retry:hover {
  border-color: color-mix(in srgb, var(--night) 35%, transparent);
  background: color-mix(in srgb, var(--night) 7%, transparent);
}

.track-map__all-retry:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.track-map__all-owner {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border: 1px solid color-mix(in srgb, var(--lime) 70%, var(--line-soft));
  border-radius: 999px;
  background: var(--lime-soft);
  color: var(--night);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.track-map__all-owner:hover {
  border-color: var(--lime);
  background: var(--lime);
}

.track-map__all-owner:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.track-map__all-tooltip-text {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: baseline;
  font-size: 12px;
}

/* Карта с профилем слева, список треков — вертикальной панелью справа.
   Такая же раскладка, как в 3D-обзоре (components/AllTracks3D.vue) */
.track-map__body {
  display: flex;
  flex: 1 1 auto;
  gap: 8px;
  min-height: 0;
}

.track-map__main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  min-height: 0;
}

/* Всё, что стоит под картой: кнопка 3D, профиль высоты, подсказки, статистика и фото.
   Область прокручивается сама, если не помещается: колонка карты занимает ровно
   высоту экрана, поэтому длинный профиль со сводкой и фото раньше уводили последний
   блок за нижний край страницы. Карта при этом остаётся на месте — ужимается до
   своей минимальной высоты не она, а эта область */
.track-map__details {
  display: flex;
  flex: 0 1 auto;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
}

.track-map__button {
  padding: 10px 20px;
  border: 2px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.2s ease, background 0.2s ease;
}

.track-map__button:hover:not(:disabled) {
  background: color-mix(in srgb, var(--coral) 10%, transparent);
  transform: translateY(-2px);
}

.track-map__button:active:not(:disabled) {
  transform: translateY(0);
}

.track-map__button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.track-map__button:disabled {
  cursor: progress;
  opacity: 0.55;
}

/* Кнопки «Выбрать GPX-файлы» и «Создать трек»: округлые, как ссылки в шапке сайта */
.track-map__action {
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

.track-map__action:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--night) 35%, transparent);
  background: color-mix(in srgb, var(--night) 7%, transparent);
}

.track-map__action:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.track-map__action:disabled {
  cursor: progress;
  opacity: 0.55;
}

.track-map__action--primary {
  border-color: var(--coral);
  background: transparent;
  color: var(--night);
}

.track-map__action--primary:hover:not(:disabled) {
  border-color: var(--coral);
  background: color-mix(in srgb, var(--coral) 8%, transparent);
}

/* Поле выбора GPX скрытое: его открывает кнопка загрузки */
.track-map__input {
  display: none;
}

/* Название открытого трека над профилем высоты: слева имя с карандашом вплотную,
   справа — кнопка редактора точек. Правка названия идёт на месте, без окон,
   как в строке списка (components/TrackList.vue) */
.track-map__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

/* Имя и карандаш вместе: блок занимает только нужную ширину, поэтому карандаш стоит
   сразу за названием, а не у правого края строки */
.track-map__track-head {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.track-map__track-name {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--night);
  font-size: 16px;
  font-weight: 800;
  letter-spacing: -0.02em;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-map__track-name:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.track-map__track-name:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
  border-radius: 4px;
}

.track-map__track-rename {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: var(--surface);
  color: var(--stone);
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.track-map__track-rename:hover {
  border-color: var(--lime);
  background: var(--lime-soft);
  color: var(--night);
}

.track-map__track-rename:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.track-map__track-rename-icon {
  display: block;
  width: 16px;
  height: 16px;
}

/* Кнопки разделения и редактора точек — рядом с названием и карандашом: светлые,
   со значками. Блок уходит к правому краю строки: имя с карандашом остаются слева */
.track-map__track-actions {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.track-map__button--edit {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border: 2px solid color-mix(in srgb, var(--night) 22%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font-size: 13px;
  font-weight: 700;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.track-map__button--edit:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--night) 35%, transparent);
  background: color-mix(in srgb, var(--night) 7%, transparent);
  transform: none;
  filter: none;
  box-shadow: none;
}

.track-map__button--edit:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.track-map__button-icon {
  display: block;
  width: 16px;
  height: 16px;
}

/* Поле правки названия занимает ту же строку: имя и карандаш заменяются вводом и
   кнопками «ОК» / «✕» — как в строке списка, только ниже по размеру */
.track-map__rename {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.track-map__rename-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 7px 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
}

.track-map__rename-input:focus {
  border-color: var(--night);
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.track-map__rename-save,
.track-map__rename-cancel {
  flex: 0 0 auto;
  min-width: 38px;
  padding: 7px 10px;
  border: 2px solid transparent;
  border-radius: 999px;
  background: var(--surface);
  font: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}

.track-map__rename-save {
  border-color: var(--coral);
  background: transparent;
  color: var(--night);
  font-weight: 700;
}

.track-map__rename-save:hover:enabled {
  background: color-mix(in srgb, var(--coral) 10%, transparent);
}

.track-map__rename-cancel {
  border-color: color-mix(in srgb, var(--night) 22%, transparent);
  color: var(--stone);
  font-size: 15px;
}

.track-map__rename-cancel:hover:enabled {
  border-color: color-mix(in srgb, var(--night) 35%, transparent);
  background: color-mix(in srgb, var(--night) 7%, transparent);
  color: var(--night);
}

.track-map__rename-save:focus-visible,
.track-map__rename-cancel:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.track-map__rename-save:disabled,
.track-map__rename-cancel:disabled {
  cursor: progress;
  opacity: 0.55;
}

/* На узком экране имя не растягивает карандаш и не ломает строку: оно по-прежнему
   обрезается многоточием, а поле правки занимает всю ширину */
@media (max-width: 640px) {
  .track-map__rename {
    flex-wrap: wrap;
  }

  .track-map__rename-input {
    flex: 1 1 100%;
  }

  /* Кнопкам хватает значков: подписи на телефоне лишние,
     а название трека и так стоит рядом */
  .track-map__button--edit {
    padding: 6px 8px;
    gap: 0;
    font-size: 0;
  }

  .track-map__button-icon {
    width: 18px;
    height: 18px;
  }
}

/* Переключатель видов над картой: треки, тепловая карта, все треки в 3D.
   Сам вид переключателя — в components/MapViewModes.vue, здесь только его место */
.track-map__modes {
  margin-left: 0;
}

/* Карта со свитчером фото: свитчер лежит поверх карты, но вне контейнера
   Leaflet — жесты карты он не перехватывает */
.track-map__canvas-wrap {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  min-height: 240px;
}

/* Свитчеры «Фото» и «Вершины» поверх карты, справа сверху. Слой выше маркеров,
   но ниже попапов — карточка снимка важнее свитчеров (как на карте трека) */
.track-map__switches {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 700;
  display: flex;
  align-items: center;
  gap: 8px;
}

.track-map__canvas {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 240px;
  border-radius: var(--r);
  overflow: hidden;
  background: var(--surface-soft);
  box-shadow: 0 0 0 1px var(--line-soft), var(--shadow-panel);
}

/* leaflet.heat кладёт canvas поверх всей карты — он не должен перехватывать клики и драг */
.track-map__canvas :deep(.leaflet-heatmap-layer) {
  pointer-events: none;
}

/* Подпись трека: название на «плашке» над серединой линии (см. addLabel) */
.track-map__canvas :deep(.track-label) {
  max-width: 180px;
  padding: 4px 10px;
  overflow: hidden;
  /* Ни рамки, ни стрелки: подпись читается как аккуратная плашка поверх карты */
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  /* Мягкая тень отделяет плашку от пёстрой карты, не споря с линией трека */
  box-shadow:
    0 1px 2px color-mix(in srgb, var(--night) 14%, transparent),
    0 6px 16px color-mix(in srgb, var(--night) 18%, transparent);
  color: var(--night);
  font-family: var(--f);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.01em;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
  /* Стрелки у подписи нет, поэтому отступ leaflet.css под неё (margin-top: -6px
     у .leaflet-tooltip-top) не нужен: подпись стоит ровно на offset из addLabel */
  margin: 0;
  /* Подпись кликабельна: по названию трек открывается так же, как по линии
     (см. addLabel и LABEL_OPTIONS.interactive) */
  pointer-events: auto;
  cursor: pointer;
}

/* Постоянной подписи стрелка не нужна — она только цепляет взгляд */
.track-map__canvas :deep(.track-label::before) {
  display: none;
}

/* Подпись выбранного трека — того же цвета, что и его линия */
.track-map__canvas :deep(.track-label--active) {
  background: var(--coral);
  color: var(--night);
  box-shadow:
    0 1px 2px color-mix(in srgb, var(--night) 28%, transparent),
    0 8px 20px color-mix(in srgb, var(--coral) 45%, transparent);
}

/* Мелкий масштаб: подписи скрыты, чтобы не наезжали друг на друга.
   Активный трек подписан всегда — его название важнее остальных */
.track-map__canvas.labels-hidden :deep(.track-label) {
  display: none;
}

.track-map__canvas.labels-hidden :deep(.track-label--active) {
  display: block;
}

/* Маркеры фото и попап снимка — общие с картой трека: assets/css/map-photos.css */

/* Маркер-«облачко» точки с комментариями: маленький коралловый кружок с
   хвостиком, не перехватывает клики по линии трека */
.track-map__canvas :deep(.track-comment-marker-wrapper) {
  border: none;
  background: none;
}

.track-map__canvas :deep(.track-comment-marker) {
  position: relative;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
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

.track-map__canvas :deep(.track-comment-marker::after) {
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

.track-map__canvas :deep(.track-comment-marker:hover) {
  background: var(--lime);
  transform: scale(1.08);
}

.track-map__canvas :deep(.track-comment-marker:hover::after) {
  background: var(--lime);
}

/* Подсказка на линии «Комментировать это место»: та же стеклянная карточка,
   что и у остальных попапов карты */
.track-map__canvas :deep(.track-map__line-comment) {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-width: 220px;
}

.track-map__canvas :deep(.track-map__line-comment-hint) {
  margin: 0;
  color: var(--night);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.35;
}

.track-map__canvas :deep(.track-map__line-comment-button) {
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

.track-map__canvas :deep(.track-map__line-comment-button:hover) {
  filter: brightness(1.07);
}

.track-map__canvas :deep(.track-map__line-comment-button:focus-visible) {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* Метка группы — другого цвета, чем маркеры фото, с числом снимков */
.track-map__canvas :deep(.track-photo-group-marker-wrapper) {
  border: none;
  background: none;
}

.track-map__canvas :deep(.track-photo-group-marker) {
  padding: 4px 10px;
  border-radius: 999px;
  background: #5f3dc4;
  box-shadow: 0 2px 8px rgba(46, 16, 101, 0.35);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.track-map__error {
  margin: 0;
  padding: 10px 14px;
  border-radius: var(--r);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 14px;
}

/* Нейтральные подсказки: вход на сервер (стоит над картой) и загрузка списка треков */
.track-map__notice {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--line);
  border-radius: var(--r);
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 14px;
}

.track-map__link {
  color: var(--night);
  font-weight: 700;
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
}

.track-map__link:hover {
  color: var(--accent-ink);
}

.track-map__link:focus-visible {
  border-radius: 999px;
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Предложение перенести треки, оставшиеся в localStorage прошлой версии */
.track-map__migration {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  padding: 14px 18px;
  border: 1px solid var(--lime);
  border-radius: var(--r);
  background: var(--lime-soft);
}

.track-map__migration-text {
  flex: 1 1 240px;
  margin: 0;
  color: var(--night);
  font-size: 14px;
}

.track-map__stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 24px;
  margin: 0;
  padding: 14px 18px;
  border: 1px solid var(--line);
  border-radius: var(--r);
  background: var(--surface);
}

.track-map__stat {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 0;
}

.track-map__stat dt {
  color: var(--stone);
  font-size: 13px;
}

.track-map__stat dd {
  margin: 0;
  color: var(--night);
  font-size: 16px;
  font-weight: 700;
}

/* Калории — оценка, поэтому подчёркиваем пунктиром: по наведению видна подсказка */
.track-map__kcal {
  color: var(--accent-ink);
  text-decoration: underline dotted var(--topo);
  text-underline-offset: 3px;
  cursor: help;
}

.track-map__kcal-hint {
  margin: 0;
  color: var(--stone);
  font-size: 12px;
  line-height: 1.4;
}

/* Поле поиска трека в панели списка: стоит над строками, шириной во всю панель.
   Поиск идёт по всей базе, поэтому подсказка про всех пользователей — в placeholder */
.track-map__search {
  box-sizing: border-box;
  width: 100%;
  padding: 9px 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  font-size: 13px;
}

.track-map__search::placeholder {
  color: var(--stone);
  opacity: 0.75;
}

.track-map__search:focus-visible {
  border-color: var(--night);
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Подсказка под списком: показана только часть найденного */
.track-map__list-hint {
  margin: 0;
  color: var(--stone);
  font-size: 12px;
  line-height: 1.4;
}

/* Список треков: панель сбоку от карты. Сам блок (разметка и стили) живёт в
   components/TrackList.vue — тот же, что в 3D-обзоре, поэтому здесь только место
   в раскладке: фиксированная ширина, а на узком экране панель уступает место карте.
   Обёртка нужна ради кнопки-строки, в которую список сворачивается на телефоне */
.track-map__list-shell {
  display: flex;
  flex: 0 0 370px;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  max-width: 40%;
}

.track-map__tracks-side {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

/* Кнопка вместо списка: на широком экране она не нужна — список всегда открыт.
   Вид тот же, что у свёрнутого блока пользователей (components/UsersPanel.vue,
   users-panel--collapsed): светлая панель с рамкой, подпись капсом и счётчик
   отдельной «пилюлей», как users-panel__rail-title и users-panel__rail-count */
.track-map__list-toggle {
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

.track-map__list-toggle:hover {
  background: var(--surface);
  color: var(--night);
}

.track-map__list-toggle:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.track-map__list-toggle-title {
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

.track-map__list-toggle-count {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--lime);
  color: var(--night);
  font-size: 11px;
  font-weight: 700;
}

@media (max-width: 860px) {
  /* На узких экранах список уходит под карту, а страница прокручивается целиком
     (см. pages/index.vue), поэтому блок берёт высоту по содержимому. Список при этом
     живёт в панели своей высоты и прокручивается внутри неё: выбор трека — когда под
     картой появляется профиль высоты — больше не сжимает его до пары строк */
  .track-map {
    height: auto;
    min-height: 0;
  }

  .track-map__body {
    flex: 0 0 auto;
    flex-direction: column;
  }

  .track-map__main {
    flex: 0 0 auto;
  }

  /* Страница на узком экране прокручивается целиком (pages/index.vue), высота
     области под картой ничем не ограничена — своя прокрутка ей не нужна */
  .track-map__details {
    overflow: visible;
  }

  /* Сама карта занимает большую часть экрана, как 3D-карта в обзоре */
  .track-map__canvas-wrap {
    flex: 0 0 auto;
    height: 60vh;
    min-height: 280px;
  }

  /* На телефоне обёртка не занимает места в колонке: кнопка списка встаёт в общую
     нижнюю строку с кнопкой «Пользователи» (UsersPanel), а раскрытый список
     всплывает шторкой над этой строкой */
  .track-map__list-shell {
    display: contents;
  }

  /* Кнопка «Треки» в нижней строке: левая половина экрана. Высота и отступ снизу
     те же, что у кнопки «Пользователи», и приходят из переменных страницы карты */
  .track-map__list-toggle {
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

  .track-map__list-toggle--active,
  .track-map__list-toggle--active:hover {
    border-color: var(--lime);
    background: var(--lime);
    color: var(--night);
  }

  .track-map__list-toggle--active .track-map__list-toggle-count {
    background: var(--surface);
  }

  /* Раскрытый список — шторка снизу над строкой кнопок: высота по содержимому,
     но не выше 70% экрана, длинный список листается внутри */
  .track-map__tracks-side {
    position: fixed;
    left: 8px;
    right: 8px;
    bottom: var(--map-sheet-bottom, calc(62px + env(safe-area-inset-bottom, 0px)));
    z-index: 1000;
    flex: 0 0 auto;
    height: auto;
    min-height: 0;
    max-height: min(70dvh, 560px);
    animation: track-map-sheet-in 0.18s ease-out;
  }

  .track-map__list-shell--collapsed .track-map__tracks-side {
    display: none;
  }

  @keyframes track-map-sheet-in {
    from {
      opacity: 0;
      transform: translateY(16px);
    }

    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
}

@media (max-width: 600px) {
  /* Переключатель видов занимает отдельную строку во всю ширину, кнопка
     полного экрана остаётся справа в той же строке */
  .track-map__toolbar-right {
    flex: 1 1 100%;
    margin-left: 0;
  }

  .track-map__modes {
    flex: 1 1 auto;
  }

  .track-map__stats {
    gap: 4px 16px;
    padding: 8px 10px;
  }

  .track-map__stat dd {
    font-size: 15px;
  }

  .track-map__toolbar {
    padding-top: 8px;
  }
}

/* --- Полный экран ----------------------------------------------------------
   Карта в режимах «Треки» и «Heatmap» растягивается на всё окно, как и 3D-обзор:
   остаётся только карта — без тулбара, подробностей под ней и шторок. Выход —
   кнопка на самой карте справа сверху и Escape. Это position: fixed, а не
   Fullscreen API: браузер не спрашивает разрешений, и на телефонах работает так же.
   z-index ниже редактора трека (2000) и модалки фото (2600) */
.track-map--fullscreen {
  position: fixed;
  inset: 0;
  z-index: 1500;
  height: auto;
  min-height: 0;
  gap: 0;
  background: var(--paper);
}

.track-map--fullscreen .track-map__toolbar,
.track-map--fullscreen .track-map__notice,
.track-map--fullscreen .track-map__error,
.track-map--fullscreen .track-map__all-status,
.track-map--fullscreen .track-map__details,
.track-map--fullscreen .track-map__list-shell,
.track-map--fullscreen :deep(.drafts) {
  display: none;
}

/* Свитчеры фото и вершин в полном экране прячем вместе с остальными элементами
   над картой: маркеры снимков и подписи вершин на самой карте остаются */
.track-map--fullscreen .track-map__switches {
  display: none;
}

.track-map--fullscreen .track-map__body,
.track-map--fullscreen .track-map__main {
  flex: 1 1 auto;
  min-height: 0;
}

.track-map--fullscreen .track-map__canvas-wrap {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
}

/* Карта во весь экран — без отступов и скруглений: это уже не карточка в
   раскладке, а сам экран */
.track-map--fullscreen .track-map__canvas {
  min-height: 0;
  border-radius: 0;
  box-shadow: none;
}

/* Кнопка-иконка в тулбаре: та же светлая кнопка, что и в 3D-обзоре, только
   квадратная — подпись у неё в title и aria-label */
.track-map__icon-button {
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

.track-map__icon-button:hover {
  border-color: color-mix(in srgb, var(--night) 35%, transparent);
  background: color-mix(in srgb, var(--night) 7%, transparent);
}

.track-map__icon-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.track-map__icon {
  display: block;
  width: 18px;
  height: 18px;
}

/* Выход из полного экрана — на самой карте, справа сверху. Светлая «пилюля»
   с подписью: заметна на любом рельефе */
.track-map__fs-exit {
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

.track-map__fs-exit:hover {
  background: var(--surface);
}

.track-map__fs-exit:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* На узких экранах остаётся только иконка, как и у кнопки выхода в 3D-обзоре */
@media (max-width: 860px) {
  .track-map__fs-exit-label {
    display: none;
  }

  .track-map__fs-exit {
    width: 36px;
    height: 36px;
    padding: 0;
  }
}
</style>
