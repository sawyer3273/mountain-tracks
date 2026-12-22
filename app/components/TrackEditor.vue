<script setup>
// Редактор трека: полные точки на карте Leaflet, удаление и перетаскивание точек,
// поиск и удаление «битых» точек GPS, очистка точек на привалах, отмена правок и
// возврат к исходной версии.
// Работает только со своим треком: список своих треков и так требует сессии,
// чужие треки на карте редактор не открывает.
//
// Тот же редактор создаёт и новый трек: если trackId не передан, он открывается
// пустым, клики по карте ставят точки, а сохранение собирает трек на сервере
// (POST /api/tracks/manual) — в нём же задаются название и дата похода.
//
// Точки приходят с сервера целиком (GET /points?full=1) в компактном виде
// [lon, lat, ele, time] и в том же виде уходят обратно при сохранении.
import { dateInputValue, isoFromDateInput, maxDateInput, trackDateIso } from '#shared/utils/trackDate'
import {
  REST_MINUTES_MAX,
  REST_MINUTES_MIN,
  REST_RADIUS_MAX_M,
  REST_RADIUS_MIN_M
} from '#shared/utils/restPoints'
import { usePhotos } from '~/composables/usePhotos'
import { useTrackEditor } from '~/composables/useTrackEditor'
import {
  createTrackFromPoints,
  fetchTrackFullPoints,
  restoreTrackPoints,
  saveTrackPoints,
  toMessage,
  updateTrackCover
} from '~/utils/trackApi'
import 'leaflet/dist/leaflet.css'

const props = defineProps({
  // Трек, который правим: точки запрашиваются заново при открытии. Без id редактор
  // открывается пустым — сохранение создаст новый трек
  trackId: { type: String, default: '' },
  // Название для заголовка; после сохранения берётся из ответа сервера
  trackName: { type: String, default: '' }
})

const emit = defineEmits(['close', 'saved'])

// Нового трека ещё нет на сервере: редактор работает как «создать», а не «править»
const isCreating = computed(() => !props.trackId)

const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

// Центр карты до загрузки трека (Эльбрус) — как у основной карты
const DEFAULT_CENTER = [43.3499, 42.4453]
const DEFAULT_ZOOM = 8
const FIT_PADDING = [24, 24]

// Точек в треке бывает очень много: на экране рисуем не больше этого числа,
// а на мелком масштабе — только линию. Редактировать точки удобнее вблизи,
// поэтому маркеры появляются с POINTS_MIN_ZOOM
const MAX_VISIBLE_POINTS = 3000
const POINTS_MIN_ZOOM = 13
// Радиус попадания в маркер: кружок точки рисуется радиусом 3 px, плюс 1 px «на промах»
const POINT_HIT_PX = 4

const TRACK_STYLE = { color: '#d9480f', weight: 4, opacity: 0.9 }
const POINT_STYLE = {
  radius: 3,
  color: '#7c2d12',
  weight: 1,
  fillColor: '#ffffff',
  fillOpacity: 0.9
}
// Найденные «битые» точки — красным, выбранная — крупным синим кружком
const BROKEN_STYLE = { radius: 5, color: '#c92a2a', weight: 2, fillColor: '#ffe3e3', fillOpacity: 1 }
const SELECTED_STYLE = { radius: 8, color: '#1d4ed8', weight: 3, fillColor: '#ffffff', fillOpacity: 1 }
// Точки, выделенные рамкой: заметно крупнее обычных, но мельче одиночного выбора
const BOX_STYLE = { radius: 6, color: '#1d4ed8', weight: 2, fillColor: '#bfdbfe', fillOpacity: 1 }

const MODES = [
  { value: 'select', label: 'Выбрать' },
  { value: 'delete', label: 'Удалить' },
  { value: 'move', label: 'Переместить' },
  { value: 'add', label: 'Добавить точку' }
]

const MODE_HINTS = {
  select: 'Клик по точке выбирает её. Shift + рамка выделяет все точки в области — их убирает кнопка «Удалить выделенное»',
  delete: 'Клик по точке удаляет её. Shift + рамка выделяет группу точек, «Удалить выделенное» убирает их разом',
  move: 'Клик по точке, затем перетащите появившийся маркер',
  add: 'Клик по карте добавляет точку: она встаёт в ближайшее место линии, а клик за концом или перед началом линии продлевает трек. Высота и время берутся у соседних точек'
}

// Сообщение под картой после добавления точки: у края трека важно сказать, что
// точка не «потерялась» между соседями, а стала началом или концом линии
const ADD_EDGE_MESSAGES = {
  start: 'Точка добавлена в начало трека',
  end: 'Точка добавлена в конец трека'
}

const {
  segments,
  mode,
  selected,
  broken,
  boxSelection,
  options,
  isFindingBroken,
  restOptions,
  pointCount,
  lineSegmentCount,
  brokenCount,
  boxCount,
  canUndo,
  canRedo,
  isDirty: isPointsDirty,
  resetState,
  clearBoxSelection,
  selectPoint,
  selectPointsInBox,
  setMode,
  removePoints,
  removeBoxSelection,
  removeBrokenPoints,
  removeRestPoints,
  movePoint,
  addPoint,
  findBrokenPoints,
  undo,
  redo,
  markSaved,
  segmentsForSave
} = useTrackEditor()

const {
  photosOfTrack,
  loadPhotos,
  isLoading: isPhotosLoading,
  hasLoaded: hasPhotosLoaded,
  errorMessage: photosError
} = usePhotos()

const mapEl = ref(null)
const closeButtonEl = ref(null)
// Новый трек нечего грузить с сервера: редактор сразу готов к кликам по карте
const isLoading = ref(!isCreating.value)
const isSaving = ref(false)
const isRestoring = ref(false)
const loadError = ref('')
const actionError = ref('')
const statusMessage = ref('')
// Что подтверждаем: '' — ничего, 'close' — выйти с несохранёнными правками,
// 'restore' — вернуть исходный трек
const confirmState = ref('')
const hasOriginal = ref(false)
const name = ref(props.trackName)
// Дата похода нового трека: в нарисованном вручную треке времени точек нет, поэтому
// её выбирают в форме. По умолчанию — сегодняшний день
const date = ref(isCreating.value ? dateInputValue(Date.now()) : '')
const maxDate = maxDateInput()
// Текущий масштаб карты: от него зависит, показывать ли маркеры точек
const zoom = ref(0)
// Обложка трека: выбранное фото (id) и состояние на момент загрузки/сохранения.
// Пустая строка — обложка автоматически, первым фото трека
const savedCoverPhotoId = ref('')
const coverPhotoId = ref('')
const isCoverPanelOpen = ref(false)
// Окно очистки привалов: маленькая форма с порогом времени и радиусом
const isRestModalOpen = ref(false)
const restMinutesEl = ref(null)
// Окно удаления битых точек: пороги скорости и скачка выбираются в окне
const isBrokenModalOpen = ref(false)
const brokenSpeedEl = ref(null)

const trackPhotos = computed(() =>
  isCreating.value ? [] : photosOfTrack(props.trackId)
)
const isCoverDirty = computed(() => coverPhotoId.value !== savedCoverPhotoId.value)
const isDirty = computed(() => isPointsDirty.value || isCoverDirty.value)

const isBusy = computed(() => isLoading.value || isSaving.value || isRestoring.value)
const dialogLabel = computed(() => {
  if (isCreating.value) return 'Новый трек'

  return name.value ? `Редактор трека ${name.value}` : 'Редактор трека'
})
const modeHint = computed(() => MODE_HINTS[mode.value] ?? '')
const isZoomLow = computed(() => zoom.value > 0 && zoom.value < POINTS_MIN_ZOOM)
// Сохранять есть что: в новом треке — когда нарисована хотя бы одна линия,
// в существующем — когда остались несохранённые правки
const canSave = computed(() =>
  isCreating.value ? lineSegmentCount.value > 0 : isDirty.value
)

const selectedPoint = computed(() => {
  const item = selected.value

  return item ? segments.value[item.seg]?.[item.index] ?? null : null
})

const selectedLabel = computed(() =>
  selected.value
    ? `Точка ${selected.value.index + 1} · отрезок ${selected.value.seg + 1}`
    : ''
)

const confirmText = computed(() => {
  if (confirmState.value === 'close') return 'В треке есть несохранённые изменения.'
  if (confirmState.value === 'restore') return 'Вернуть исходный трек? Все правки будут потеряны.'

  return ''
})

const numberFormat = new Intl.NumberFormat('ru-RU')
const coordinateFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 6,
  maximumFractionDigits: 6
})

function formatCount(value) {
  return numberFormat.format(value)
}

function formatCoordinate(value) {
  return Number.isFinite(value) ? coordinateFormat.format(value) : '—'
}

function formatElevation(value) {
  return Number.isFinite(value) ? `${Math.round(value)} м` : ''
}

function formatPointTime(value) {
  return Number.isFinite(value) ? new Date(value).toLocaleString('ru-RU') : ''
}

// Выбранная в календаре дата → ISO; null — поле пустое или дата вне границ
// (раньше 2000 года, позже завтрашнего дня)
function startedAtIso() {
  const iso = isoFromDateInput(date.value)

  return iso && trackDateIso(iso) ? iso : null
}

// --- Карта Leaflet ---------------------------------------------------------
// Leaflet импортируется динамически: до onMounted модуль на сервере не нужен,
// а сам редактор открывается только по действию пользователя
let map = null
let leaflet = null
// Один canvas на все линии и точки: на больших треках SVG-слой тормозит
let canvasRenderer = null
let lineLayer = null
let pointsLayer = null
let brokenLayer = null
let boxLayer = null
let selectedMarker = null
let dragMarker = null
let boxRectangle = null
let boxStart = null
let renderFrame = 0
let bodyOverflow = ''

function removeLayer(layer) {
  if (layer) layer.remove()

  return null
}

function allLatLngs() {
  const result = []

  for (const segment of segments.value) {
    for (const point of segment) result.push([point[1], point[0]])
  }

  return result
}

function fitMap() {
  if (!map || !leaflet) return

  const points = allLatLngs()

  if (!points.length) return

  map.fitBounds(leaflet.latLngBounds(points), { padding: FIT_PADDING, animate: false })
}

// Линия рисуется всегда: на мелком масштабе она остаётся ориентиром, даже когда
// маркеры точек скрыты
function renderLines() {
  if (!map || !leaflet) return

  lineLayer = removeLayer(lineLayer)

  const lines = segments.value
    .filter((segment) => segment.length > 1)
    .map((segment) => segment.map((point) => [point[1], point[0]]))

  if (!lines.length) return

  lineLayer = leaflet
    .layerGroup(
      lines.map((latLngs) =>
        leaflet.polyline(latLngs, {
          ...TRACK_STYLE,
          renderer: canvasRenderer,
          interactive: false
        })
      )
    )
    .addTo(map)
}

// Точки, попадающие в текущий вид. При сильном приближении их всё равно может
// быть слишком много — тогда берём каждую N-ю, чтобы карта не подвисала.
// Выбранная и найденные точки рисуются отдельными слоями и не теряются
function visiblePointEntries() {
  if (!map || map.getZoom() < POINTS_MIN_ZOOM) return []

  const bounds = map.getBounds().pad(0.05)
  const entries = []

  segments.value.forEach((points, seg) => {
    points.forEach((point, index) => {
      if (bounds.contains([point[1], point[0]])) entries.push({ seg, index })
    })
  })

  if (entries.length <= MAX_VISIBLE_POINTS) return entries

  const step = Math.ceil(entries.length / MAX_VISIBLE_POINTS)
  const sampled = []

  for (let index = 0; index < entries.length; index += step) sampled.push(entries[index])

  return sampled
}

function renderPoints() {
  if (!map || !leaflet) return

  pointsLayer = removeLayer(pointsLayer)
  pointsLayer = leaflet.layerGroup().addTo(map)

  for (const { seg, index } of visiblePointEntries()) {
    const point = segments.value[seg][index]
    const marker = leaflet.circleMarker([point[1], point[0]], {
      ...POINT_STYLE,
      renderer: canvasRenderer,
      // Клик по маркеру не должен «просачиваться» на карту: в режиме «Добавить
      // точку» это добавило бы новую точку рядом с существующей
      bubblingMouseEvents: false
    })

    marker.on('click', () => onPointClick(seg, index))
    marker.addTo(pointsLayer)
  }
}

// Найденные точки показываем на любом масштабе: их немного, и по ним удобно
// оценить, где именно трек «сорвался»
function renderBroken() {
  if (!map || !leaflet) return

  brokenLayer = removeLayer(brokenLayer)
  brokenLayer = leaflet.layerGroup().addTo(map)

  const entries = broken.value
  const step = Math.max(1, Math.ceil(entries.length / MAX_VISIBLE_POINTS))

  for (let index = 0; index < entries.length; index += step) {
    const { seg, index: pointIndex } = entries[index]
    const point = segments.value[seg]?.[pointIndex]

    if (!point) continue

    leaflet
      .circleMarker([point[1], point[0]], {
        ...BROKEN_STYLE,
        renderer: canvasRenderer,
        interactive: false
      })
      .addTo(brokenLayer)
  }
}

// Точки, выделенные рамкой, подсвечиваем синим на любом масштабе: пользователь
// должен видеть, что именно попадёт под «Удалить выделенное». Подсветку, как и
// найденные точки, прореживаем — выделить можно и десятки тысяч точек
function renderBoxSelection() {
  if (!map || !leaflet) return

  boxLayer = removeLayer(boxLayer)
  boxLayer = leaflet.layerGroup().addTo(map)

  const entries = boxSelection.value
  const step = Math.max(1, Math.ceil(entries.length / MAX_VISIBLE_POINTS))

  for (let position = 0; position < entries.length; position += step) {
    const { seg, index } = entries[position]
    const point = segments.value[seg]?.[index]

    if (!point) continue

    leaflet
      .circleMarker([point[1], point[0]], {
        ...BOX_STYLE,
        renderer: canvasRenderer,
        interactive: false
      })
      .addTo(boxLayer)
  }
}

function renderSelection() {
  if (!map || !leaflet) return

  selectedMarker = removeLayer(selectedMarker)
  dragMarker = removeLayer(dragMarker)

  const point = selectedPoint.value

  if (!point) return

  const latLng = [point[1], point[0]]

  selectedMarker = leaflet
    .circleMarker(latLng, { ...SELECTED_STYLE, renderer: canvasRenderer, interactive: false })
    .addTo(map)

  // Canvas-кружок перетащить нельзя, поэтому в режиме «Переместить» поверх
  // выбранной точки кладём маркер с divIcon — он и таскается мышью и пальцем
  if (mode.value !== 'move') return

  dragMarker = leaflet
    .marker(latLng, {
      draggable: true,
      autoPan: true,
      keyboard: false,
      icon: leaflet.divIcon({
        className: 'track-editor__handle-wrap',
        html: '<span class="track-editor__handle"></span>',
        iconSize: [22, 22],
        iconAnchor: [11, 11]
      })
    })
    .addTo(map)

  dragMarker.on('dragend', onDragEnd)
}

function renderAll() {
  renderLines()
  renderPoints()
  renderBroken()
  renderBoxSelection()
  renderSelection()
}

// Перерисовка точек на перемещение и зум — через requestAnimationFrame: события
// moveend/zoomend идут пачками, и без этого карта дёргалась бы на каждом
function schedulePointsRender() {
  if (renderFrame) cancelAnimationFrame(renderFrame)

  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0
    zoom.value = map ? map.getZoom() : zoom.value
    renderPoints()
    // Маркеры точек пересоздаются последними в списке слоёв, поэтому найденные
    // и выделенные точки перерисовываем заново — иначе они окажутся под ними
    if (broken.value.length) renderBroken()
    if (boxSelection.value.length) renderBoxSelection()
    renderSelection()
  })
}

function onViewChange() {
  if (map) zoom.value = map.getZoom()

  schedulePointsRender()
}

function onDragEnd() {
  if (!dragMarker || !selected.value) return

  const { lat, lng } = dragMarker.getLatLng()
  const moved = movePoint(selected.value.seg, selected.value.index, lng, lat)

  statusMessage.value = moved ? 'Точка перемещена' : ''
  actionError.value = ''

  // Правка не прошла (точку отпустили на месте) — возвращаем маркер к точке
  if (!moved) renderSelection()
}

function onPointClick(seg, index) {
  if (isBusy.value) return

  if (mode.value === 'delete') {
    const removed = removePoints([{ seg, index }])

    actionError.value = ''
    statusMessage.value = removed ? 'Точка удалена' : ''

    if (removed) return
  }

  selectPoint(seg, index)
  statusMessage.value = ''
}

// Радиус попадания в маркер в метрах. В проекции Меркатора пиксель экрана стоит
// одинаково по обеим осям, поэтому достаточно двух соседних точек экрана на широте
// клика. На мелком масштабе кружки точек не рисуются — попадать некуда, и допуск
// нулевой: клик ставит новую точку, а не выбирает невидимую
function hitToleranceMeters(lat) {
  if (!map || map.getZoom() < POINTS_MIN_ZOOM) return 0

  const point = map.latLngToContainerPoint([lat, map.getCenter().lng])

  return map.distance(
    map.containerPointToLatLng(point),
    map.containerPointToLatLng(point.add([POINT_HIT_PX, 0]))
  )
}

// Клик по карте в режиме «Добавить точку»: точка встаёт в ближайшее место линии.
// Масштаб может быть мелким, поэтому после правки ничего не приближаем — точку
// видно в счётчике точек и в подписи выбранной точки
function onMapClick(event) {
  if (isBusy.value || mode.value !== 'add') return
  // Двойной клик — это ещё и зум карты: второй клик серии не должен ставить
  // точку поверх первой (в браузере он приходит с detail = 2)
  if (event.originalEvent?.detail > 1) return

  const { lat, lng } = event.latlng
  const added = addPoint(lng, lat, hitToleranceMeters(lat))

  actionError.value = ''

  if (!added) {
    statusMessage.value = 'Добавить точку не удалось: в треке нет линии'

    return
  }

  // Клик в пределах маркера не плодит точку поверх точки — она просто выбирается
  if (added.existing) {
    statusMessage.value = 'Здесь уже есть точка — она выбрана'

    return
  }

  statusMessage.value = ADD_EDGE_MESSAGES[added.edge] ?? 'Точка добавлена'
}


// --- Выделение рамкой ------------------------------------------------------
// Штатный Shift + драг в Leaflet включает boxZoom; в редакторе он выключен,
// и тот же жест в режимах «Выбрать» и «Удалить» выделяет все точки в области.
// Дальше их судьбу решает кнопка «Удалить выделенное» — случайное движение мышью
// больше ничего не удаляет
function stopBox() {
  if (map) {
    map.off('mousemove', onBoxMove)
    map.dragging.enable()
  }

  window.removeEventListener('mouseup', onBoxEnd)

  boxRectangle = removeLayer(boxRectangle)
  boxStart = null
}

function onBoxMove(event) {
  if (!boxRectangle || !boxStart) return

  boxRectangle.setBounds(leaflet.latLngBounds(boxStart, event.latlng))
}

function onBoxStart(event) {
  // Рамка — инструмент режимов «Выбрать» и «Удалить»: в «Переместить» Shift + драг
  // прокручивал бы карту, а в «Добавить точку» клик ставит точку и выделять нечего
  if (isBusy.value || (mode.value !== 'select' && mode.value !== 'delete')) return
  if (!event.originalEvent?.shiftKey) return

  event.originalEvent.preventDefault()
  // Новая рамка начинает новое выделение; старое снимаем сразу, чтобы на карте
  // не висела подсветка от прошлого раза, пока тянется область
  clearBoxSelection()
  boxStart = event.latlng

  map.dragging.disable()
  boxRectangle = leaflet
    .rectangle(leaflet.latLngBounds(boxStart, boxStart), {
      color: '#1d4ed8',
      weight: 1,
      dashArray: '4 4',
      fillColor: '#3b82f6',
      fillOpacity: 0.12,
      interactive: false
    })
    .addTo(map)

  map.on('mousemove', onBoxMove)
  // mouseup ловим на window: курсор может уйти за край карты и даже окна
  window.addEventListener('mouseup', onBoxEnd)
}

function onBoxEnd() {
  const rectangle = boxRectangle

  if (!rectangle) {
    stopBox()

    return
  }

  const bounds = rectangle.getBounds()

  stopBox()

  const points = []

  segments.value.forEach((segment, seg) => {
    segment.forEach((point, index) => {
      if (bounds.contains([point[1], point[0]])) points.push({ seg, index })
    })
  })

  const count = selectPointsInBox(points)

  if (!count) {
    statusMessage.value = 'В рамку не попала ни одна точка'

    return
  }

  actionError.value = ''
  statusMessage.value = `Выделено точек: ${formatCount(count)}`
}

function onRemoveBoxSelection() {
  const count = removeBoxSelection()

  statusMessage.value = count ? `Удалено точек: ${formatCount(count)}` : ''
}

// --- Действия --------------------------------------------------------------
function onModeChange(next) {
  if (mode.value === next) return

  setMode(next)
  actionError.value = ''
  statusMessage.value = ''
}

function onUndo() {
  if (undo()) statusMessage.value = 'Правка отменена'
}

function onRedo() {
  if (redo()) statusMessage.value = 'Правка возвращена'
}

function openBrokenModal() {
  if (isBusy.value || isFindingBroken.value) return

  actionError.value = ''
  statusMessage.value = ''
  isBrokenModalOpen.value = true
  nextTick(() => brokenSpeedEl.value?.focus())
}

function closeBrokenModal() {
  if (isFindingBroken.value) return

  isBrokenModalOpen.value = false
}

// Поиск и удаление — одно действие пользователя: все найденные точки уходят
// одной записью в истории, поэтому «Отменить» возвращает их разом
async function onRemoveBroken() {
  if (isBusy.value || isFindingBroken.value) return

  actionError.value = ''
  statusMessage.value = 'Ищем битые точки…'

  const found = await findBrokenPoints()

  if (!found) {
    isBrokenModalOpen.value = false
    statusMessage.value = 'Битых точек не найдено'

    return
  }

  const count = removeBrokenPoints()

  isBrokenModalOpen.value = false
  statusMessage.value = count ? `Удалено битых точек: ${count}` : ''
}

function openRestModal() {
  if (isBusy.value) return

  actionError.value = ''
  statusMessage.value = ''
  isRestModalOpen.value = true
  nextTick(() => restMinutesEl.value?.focus())
}

function closeRestModal() {
  isRestModalOpen.value = false
}

// Очистка привалов — одно действие и одна запись в истории, поэтому «Отменить»
// возвращает все удалённые точки разом
function onRemoveRest() {
  if (isBusy.value) return

  const count = removeRestPoints()

  isRestModalOpen.value = false
  actionError.value = ''
  statusMessage.value = count
    ? `Удалено точек на привалах: ${formatCount(count)}`
    : 'Точек на привалах не найдено: увеличьте время или радиус'
}

function onDiscard() {
  emit('close')
}

function onCloseRequest() {
  if (isSaving.value || isRestoring.value) return

  actionError.value = ''

  if (isDirty.value) {
    confirmState.value = 'close'

    return
  }

  emit('close')
}

function onRestoreRequest() {
  if (!hasOriginal.value || isBusy.value) return

  actionError.value = ''
  confirmState.value = 'restore'
}

function emitSaved(result) {
  emit('saved', {
    meta: result.meta,
    segments: result.segments,
    photos: result.photos
  })
}


// Полная перезагрузка точек нужна после сохранения и возврата оригинала:
// сервер пересобирает GPX и заново прореживает точки для карты
async function reload({ fit = false } = {}) {
  isLoading.value = true
  loadError.value = ''

  try {
    const data = await fetchTrackFullPoints(props.trackId)

    resetState(data.segments)
    hasOriginal.value = data.track.hasOriginal
    savedCoverPhotoId.value = data.track.coverPhotoId ?? ''
    coverPhotoId.value = savedCoverPhotoId.value

    await nextTick()

    if (fit) fitMap()

    renderAll()
  } catch (error) {
    loadError.value = toMessage(error, 'Не удалось загрузить точки трека')
  } finally {
    isLoading.value = false
  }
}

// Создание трека, нарисованного вручную: GPX, метрики и bbox собирает сервер по
// точкам, а название и дату похода задаёт форма. После создания редактор закрывается —
// новый трек уже стоит первым в списке и открыт (где именно — решает компонент карты)
async function createTrack() {
  const trackName = name.value.trim()

  if (!trackName) {
    actionError.value = 'Укажите название трека'

    return false
  }

  const startedAt = startedAtIso()

  if (!startedAt) {
    actionError.value = 'Проверьте дату похода: не раньше 2000 года и не позже завтрашнего дня'

    return false
  }

  isSaving.value = true
  statusMessage.value = 'Сохраняем трек…'

  try {
    const result = await createTrackFromPoints({
      name: trackName,
      startedAt,
      segments: segmentsForSave()
    })

    if (result.meta?.name) name.value = result.meta.name

    markSaved()
    emitSaved(result)
    statusMessage.value = 'Трек создан'
    emit('close')

    return true
  } catch (error) {
    actionError.value = toMessage(error, 'Не удалось создать трек')
    statusMessage.value = ''

    return false
  } finally {
    isSaving.value = false
  }
}

async function onSaveRequest({ closeAfter = false } = {}) {
  if (isBusy.value) return false

  actionError.value = ''

  // Нового трека на сервере ещё нет: сохранение здесь — это создание
  if (isCreating.value) {
    const payload = segmentsForSave()

    // Сервер отклонит трек из одной точки, поэтому проверяем до запроса
    if (!payload.length) {
      actionError.value = 'В треке должно остаться не меньше двух точек'

      return false
    }

    return createTrack()
  }

  const pointsChanged = isPointsDirty.value
  const coverChanged = isCoverDirty.value
  const payload = pointsChanged ? segmentsForSave() : []

  if (pointsChanged && !payload.length) {
    actionError.value = 'В треке должно остаться не меньше двух точек'

    return false
  }

  if (!pointsChanged && !coverChanged) return false

  isSaving.value = true
  statusMessage.value = 'Сохраняем трек…'

  try {
    if (pointsChanged) {
      const result = await saveTrackPoints(props.trackId, payload)

      // Сохранённое состояние фиксируем сразу: даже если обновление обложки
      // или перезагрузка точек не удастся, правки уже на сервере
      markSaved()

      if (result.track) hasOriginal.value = result.track.hasOriginal
      if (result.meta?.name) name.value = result.meta.name

      emitSaved(result)
    }

    if (coverChanged) {
      const updatedTrack = await updateTrackCover(props.trackId, coverPhotoId.value || null)

      savedCoverPhotoId.value = updatedTrack?.coverPhotoId ?? (coverPhotoId.value || '')
      // Точек в ответе нет: карта и список обновят только метаданные трека,
      // оставив уже загруженную линию на месте
      emitSaved({ meta: updatedTrack, segments: null, photos: null })
    }

    if (pointsChanged) await reload({ fit: false })
    confirmState.value = ''
    statusMessage.value = pointsChanged ? 'Трек сохранён' : 'Обложка сохранена'

    if (closeAfter) emit('close')

    return true
  } catch (error) {
    actionError.value = toMessage(error, 'Не удалось сохранить трек')
    statusMessage.value = ''

    return false
  } finally {
    isSaving.value = false
  }
}

async function onRestoreConfirm() {
  if (isBusy.value || !hasOriginal.value) return

  confirmState.value = ''
  actionError.value = ''
  isRestoring.value = true
  statusMessage.value = 'Возвращаем исходный трек…'

  try {
    const result = await restoreTrackPoints(props.trackId)

    if (result.track) hasOriginal.value = result.track.hasOriginal

    emitSaved(result)
    await reload({ fit: false })
    statusMessage.value = 'Исходный трек восстановлен'
  } catch (error) {
    actionError.value = toMessage(error, 'Не удалось вернуть исходный трек')
    statusMessage.value = ''
  } finally {
    isRestoring.value = false
  }
}


// --- Клавиатура и жизненный цикл ------------------------------------------
function isFormTarget(target) {
  const tag = target?.tagName

  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

function onKeydown(event) {
  if (event.isComposing || isFormTarget(event.target)) return

  // Окна поверх редактора (привалы, битые точки) перехватывают горячие клавиши:
  // пока они открыты, разве что Escape окно закрывает
  if (isRestModalOpen.value || isBrokenModalOpen.value) {
    if (event.key === 'Escape') {
      if (isBrokenModalOpen.value) closeBrokenModal()
      else isRestModalOpen.value = false
    }

    return
  }

  const key = event.key.toLowerCase()

  if ((event.ctrlKey || event.metaKey) && key === 'z') {
    event.preventDefault()

    if (event.shiftKey) onRedo()
    else onUndo()

    return
  }

  if ((event.ctrlKey || event.metaKey) && key === 'y') {
    event.preventDefault()
    onRedo()

    return
  }

  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (boxCount.value) {
      event.preventDefault()
      onRemoveBoxSelection()

      return
    }

    if (selected.value) {
      event.preventDefault()

      const removed = removePoints([selected.value])

      if (removed) statusMessage.value = 'Точка удалена'
    }

    return
  }

  if (event.key === 'Escape') {
    if (confirmState.value) confirmState.value = ''
    else if (isRestModalOpen.value) isRestModalOpen.value = false
    else if (boxCount.value) clearBoxSelection()
    else if (isCoverPanelOpen.value) isCoverPanelOpen.value = false
    else onCloseRequest()
  }
}

// Предупреждаем о несохранённых правках и при закрытии вкладки
function onBeforeUnload(event) {
  if (!isDirty.value) return

  event.preventDefault()
  event.returnValue = ''
}

onMounted(async () => {
  bodyOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'

  window.addEventListener('keydown', onKeydown)
  window.addEventListener('beforeunload', onBeforeUnload)

  const L = (await import('leaflet')).default

  if (!mapEl.value) return

  leaflet = L
  map = L.map(mapEl.value, {
    center: DEFAULT_CENTER,
    zoom: DEFAULT_ZOOM,
    // boxZoom занят под удаление рамкой
    boxZoom: false
  })

  map.attributionControl.setPrefix(false)
  L.tileLayer(OSM_URL, { maxZoom: 19, attribution: OSM_ATTRIBUTION }).addTo(map)
  canvasRenderer = L.canvas({ padding: 0.5 })

  map.on('moveend zoomend', onViewChange)
  map.on('mousedown', onBoxStart)
  // Клик по карте нужен только режиму «Добавить точку» — проверка внутри
  map.on('click', onMapClick)

  zoom.value = map.getZoom()

  // Новый трек: точек с сервера нет — сразу включаем режим «Добавить точку»,
  // чтобы первый клик по карте начал линию. У существующего параллельно
  // подгружаем фото для выбора обложки
  if (isCreating.value) setMode('add')
  else await Promise.all([reload({ fit: true }), loadPhotos()])

  closeButtonEl.value?.focus()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('beforeunload', onBeforeUnload)

  document.body.style.overflow = bodyOverflow

  if (renderFrame) cancelAnimationFrame(renderFrame)

  stopBox()

  if (map) {
    map.remove()
    map = null
  }

  leaflet = null
  canvasRenderer = null
})

// Правка меняет верхний массив сегментов — перерисовываем всё; смена выбранной
// точки перерисовывает только выделение и маркер перетаскивания
watch(segments, renderAll)
watch([selected, mode], renderSelection)
watch(broken, renderBroken)
watch(boxSelection, renderBoxSelection)
</script>

<template>
  <Teleport to="body">
    <div class="track-editor" role="dialog" aria-modal="true" :aria-label="dialogLabel">
      <header class="track-editor__bar">
        <div class="track-editor__heading">
          <p class="track-editor__title">
            {{ isCreating ? 'Новый трек' : name || 'Трек' }}
            <span class="track-editor__subtitle">· {{ isCreating ? 'создание' : 'редактор' }}</span>
          </p>
          <p class="track-editor__counters">
            <span>Точек: {{ formatCount(pointCount) }}</span>
            <span>Отрезков: {{ lineSegmentCount }}</span>
            <span v-if="brokenCount" class="track-editor__badge">
              Битых: {{ formatCount(brokenCount) }}
            </span>
            <span v-if="isDirty" class="track-editor__badge track-editor__badge--dirty">
              Не сохранено
            </span>
          </p>
        </div>

        <!-- Новый трек: название и дата похода задаются здесь — взять их неоткуда,
             времени точек и имени файла у нарисованного вручную трека нет -->
        <div v-if="isCreating" class="track-editor__fields">
          <label class="track-editor__field track-editor__field--text">
            <span>Название</span>
            <input
              v-model="name"
              type="text"
              maxlength="120"
              placeholder="Например, Кругозор Мурды"
              :disabled="isBusy"
            >
          </label>

          <label class="track-editor__field">
            <span>Дата похода</span>
            <input v-model="date" type="date" :max="maxDate" :disabled="isBusy">
          </label>
        </div>

        <div class="track-editor__bar-actions">
          <button
            type="button"
            class="track-editor__button track-editor__button--primary"
            :disabled="isBusy || !canSave"
            @click="onSaveRequest()"
          >
            {{ isSaving ? 'Сохраняем…' : isCreating ? 'Создать трек' : 'Сохранить' }}
          </button>
          <button type="button" class="track-editor__button" @click="onCloseRequest">
            Отмена
          </button>
          <button
            ref="closeButtonEl"
            type="button"
            class="track-editor__button track-editor__button--close"
            aria-label="Закрыть редактор"
            @click="onCloseRequest"
          >
            ×
          </button>
        </div>
      </header>

      <div class="track-editor__toolbar">
        <div class="track-editor__group" role="group" aria-label="Режим редактирования">
          <button
            v-for="item in MODES"
            :key="item.value"
            type="button"
            class="track-editor__button track-editor__button--mode"
            :class="{ 'is-active': mode === item.value }"
            :aria-pressed="mode === item.value"
            @click="onModeChange(item.value)"
          >
            {{ item.label }}
          </button>
        </div>

        <div class="track-editor__group">
          <button type="button" class="track-editor__button" :disabled="!canUndo" @click="onUndo">
            Отменить
          </button>
          <button type="button" class="track-editor__button" :disabled="!canRedo" @click="onRedo">
            Вернуть
          </button>
        </div>

        <div class="track-editor__group">
          <button
            type="button"
            class="track-editor__button track-editor__button--danger"
            :disabled="isBusy || isFindingBroken || pointCount < 3"
            @click="openBrokenModal"
          >
            {{ isFindingBroken ? 'Ищем…' : 'Удалить битые точки' }}
          </button>
        </div>

        <div v-if="!isCreating" class="track-editor__group ">
          <button
            type="button"
            class="track-editor__button track-editor__button--danger"
            :disabled="isBusy || pointCount < 3"
            @click="openRestModal"
          >
            Очистить привалы
          </button>
        </div>


        <button
          v-if="hasOriginal"
          type="button"
          class="track-editor__button track-editor__button--ghost"
          :disabled="isBusy"
          @click="onRestoreRequest"
        >
          Вернуть исходный трек
        </button>
      </div>

      <div class="track-editor__body">
        <div
          ref="mapEl"
          class="track-editor__map"
          :class="{ 'is-add-mode': mode === 'add' }"
        />

        <section
          v-if="isCoverPanelOpen && !isCreating"
          id="track-editor-cover-panel"
          class="track-editor__cover"
          aria-label="Обложка трека"
        >
          <header class="track-editor__cover-head">
            <div>
              <h2 class="track-editor__cover-title">Обложка трека</h2>
              <p class="track-editor__cover-note">
                Выберите фото для карточки трека в профиле и превью ссылки
              </p>
            </div>
            <button
              type="button"
              class="track-editor__button track-editor__button--close"
              aria-label="Закрыть выбор обложки"
              @click="isCoverPanelOpen = false"
            >
              ×
            </button>
          </header>

          <p v-if="!hasPhotosLoaded && isPhotosLoading" class="track-editor__cover-note">
            Загружаем фото трека…
          </p>
          <p v-else-if="photosError" class="track-editor__error" role="alert">
            {{ photosError }}
          </p>
          <TrackCoverPicker
            v-else
            v-model="coverPhotoId"
            variant="dark"
            :photos="trackPhotos"
            :disabled="isBusy"
          />
        </section>

        <div v-if="isLoading" class="track-editor__overlay">
          <p>Загружаем точки трека…</p>
        </div>

        <div v-else-if="loadError" class="track-editor__overlay">
          <p class="track-editor__error" role="alert">{{ loadError }}</p>
          <button type="button" class="track-editor__button" @click="reload()">
            Повторить
          </button>
        </div>

        <p v-else-if="isZoomLow && !isCreating" class="track-editor__note track-editor__note--top">
          Приблизьте карту до масштаба {{ POINTS_MIN_ZOOM }}, чтобы точки стали доступны
        </p>

        <!-- Новый трек: пока не поставлена первая точка, подсказываем, что делать.
             В режиме правки такой подсказки нет — там точки уже нарисованы -->
        <p v-else-if="isCreating && !pointCount" class="track-editor__note track-editor__note--top">
          Кликните по карте: первая точка начнёт трек, следующие продлят линию
        </p>

        <p
          v-if="selectedPoint && !isLoading && !loadError"
          class="track-editor__note track-editor__note--bottom"
        >
          {{ selectedLabel }}: {{ formatCoordinate(selectedPoint[1]) }},
          {{ formatCoordinate(selectedPoint[0]) }}
          <template v-if="formatElevation(selectedPoint[2])">
            · {{ formatElevation(selectedPoint[2]) }}
          </template>
          <template v-if="formatPointTime(selectedPoint[3])">
            · {{ formatPointTime(selectedPoint[3]) }}
          </template>
        </p>

        <div
          v-if="confirmState"
          class="track-editor__confirm"
          role="alertdialog"
          :aria-label="confirmText"
        >
          <p>{{ confirmText }}</p>
          <div class="track-editor__confirm-actions">
            <template v-if="confirmState === 'close'">
              <button
                type="button"
                class="track-editor__button track-editor__button--primary"
                :disabled="isBusy"
                @click="onSaveRequest({ closeAfter: true })"
              >
                Сохранить и выйти
              </button>
              <button
                type="button"
                class="track-editor__button track-editor__button--danger"
                :disabled="isBusy"
                @click="onDiscard"
              >
                Выйти без сохранения
              </button>
            </template>

            <button
              v-else
              type="button"
              class="track-editor__button track-editor__button--danger"
              :disabled="isBusy"
              @click="onRestoreConfirm"
            >
              Вернуть исходный трек
            </button>

            <button
              type="button"
              class="track-editor__button"
              :disabled="isBusy"
              @click="confirmState = ''"
            >
              Отмена
            </button>
          </div>
        </div>

        <div
          v-if="boxCount && !confirmState"
          class="track-editor__selection"
          role="group"
          aria-label="Выделенные точки"
        >
          <span class="track-editor__selection-count">
            Выделено: {{ formatCount(boxCount) }}
          </span>
          <button
            type="button"
            class="track-editor__button track-editor__button--danger"
            :disabled="isBusy"
            @click="onRemoveBoxSelection"
          >
            Удалить выделенное
          </button>
          <button
            type="button"
            class="track-editor__button"
            :disabled="isBusy"
            @click="clearBoxSelection"
          >
            Снять выделение
          </button>
        </div>
      </div>

      <footer class="track-editor__footer">
        <p class="track-editor__hint">{{ modeHint }}</p>
        <p v-if="actionError" class="track-editor__error" role="alert">{{ actionError }}</p>
        <p v-else-if="statusMessage" class="track-editor__status" role="status">
          {{ statusMessage }}
        </p>
      </footer>

      <!-- Очистка привалов: маленькое окно поверх редактора. Подложка ловит
           клики мимо, поэтому карта под окном остаётся недоступной -->
      <div
        v-if="isRestModalOpen"
        class="track-editor__modal-backdrop"
        @click.self="closeRestModal"
        @keydown.esc="closeRestModal"
      >
        <form
          class="track-editor__modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="track-editor-rest-title"
          @submit.prevent="onRemoveRest"
        >
          <h2 id="track-editor-rest-title" class="track-editor__modal-title">
            Очистка точек на привалах
          </h2>
          <p class="track-editor__modal-note">
            Если точки подряд дольше указанного времени остаются в радиусе, от стоянки
            останутся только первая и последняя точки. Точки без времени не трогаем.
          </p>

          <label class="track-editor__modal-field">
            <span>Минут на привале</span>
            <input
              ref="restMinutesEl"
              v-model.number="restOptions.minutes"
              type="number"
              :min="REST_MINUTES_MIN"
              :max="REST_MINUTES_MAX"
              step="1"
              :disabled="isBusy"
            >
          </label>

          <label class="track-editor__modal-field">
            <span>Радиус, м</span>
            <input
              v-model.number="restOptions.radiusM"
              type="number"
              :min="REST_RADIUS_MIN_M"
              :max="REST_RADIUS_MAX_M"
              step="10"
              :disabled="isBusy"
            >
          </label>

          <div class="track-editor__modal-actions">
            <button
              type="submit"
              class="track-editor__button track-editor__button--primary"
              :disabled="isBusy"
            >
              Очистить
            </button>
            <button
              type="button"
              class="track-editor__button"
              :disabled="isBusy"
              @click="closeRestModal"
            >
              Отмена
            </button>
          </div>
        </form>
      </div>

      <!-- Удаление битых точек: пороги выбираются в окне, а найденные точки
           удаляются сразу — одним действием и одной записью в истории -->
      <div
        v-if="isBrokenModalOpen"
        class="track-editor__modal-backdrop"
        @click.self="closeBrokenModal"
        @keydown.esc="closeBrokenModal"
      >
        <form
          class="track-editor__modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="track-editor-broken-title"
          @submit.prevent="onRemoveBroken"
        >
          <h2 id="track-editor-broken-title" class="track-editor__modal-title">
            Удаление битых точек
          </h2>
          <p class="track-editor__modal-note">
            Удаляются точки, где трек «прыгает» далеко от маршрута или уходит в
            сторону и возвращается. Найденные точки удаляются одним действием, поэтому
            «Отменить» в редакторе возвращает их разом.
          </p>

          <label class="track-editor__modal-field">
            <span class="track-editor__modal-label">
              Скорость, м/с
              <small>
                Быстрее этого порога между соседними точками — уже не пешком
                (15 м/с — около 54 км/ч)
              </small>
            </span>
            <input
              ref="brokenSpeedEl"
              v-model.number="options.maxSpeedMps"
              type="number"
              min="1"
              max="40"
              step="1"
              :disabled="isBusy || isFindingBroken"
            >
          </label>

          <label class="track-editor__modal-field">
            <span class="track-editor__modal-label">
              Скачок, м
              <small>
                Расстояние между соседними точками: дальше этого — не ход, а
                прыжок (по умолчанию 300 м)
              </small>
            </span>
            <input
              v-model.number="options.maxJumpM"
              type="number"
              min="50"
              max="2000"
              step="50"
              :disabled="isBusy || isFindingBroken"
            >
          </label>

          <div class="track-editor__modal-actions">
            <button
              type="submit"
              class="track-editor__button track-editor__button--primary"
              :disabled="isBusy || isFindingBroken"
            >
              {{ isFindingBroken ? 'Ищем…' : 'Удалить' }}
            </button>
            <button
              type="button"
              class="track-editor__button"
              :disabled="isFindingBroken"
              @click="closeBrokenModal"
            >
              Отмена
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Редактор — полноэкранный слой поверх приложения: карте нужно много места,
   а тёмная подложка не даёт спутать её с основной картой страницы */
.track-editor {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  background: rgba(15, 23, 42, 0.9);
  color: #f1f5f9;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.track-editor__bar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-radius: 12px;
  background: rgba(30, 41, 59, 0.95);
  border: 1px solid rgba(148, 163, 184, 0.25);
}

.track-editor__heading {
  min-width: 0;
}

.track-editor__title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.track-editor__subtitle {
  font-weight: 400;
  color: #94a3b8;
}

.track-editor__counters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 4px 0 0;
  font-size: 0.8rem;
  color: #cbd5e1;
}

.track-editor__badge {
  padding: 1px 8px;
  border-radius: 999px;
  background: rgba(192, 42, 42, 0.25);
  color: #fecaca;
}

.track-editor__badge--dirty {
  background: rgba(217, 119, 6, 0.25);
  color: #fde68a;
}

.track-editor__bar-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.track-editor__toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 8px 10px;
  border-radius: 12px;
  background: rgba(30, 41, 59, 0.95);
  border: 1px solid rgba(148, 163, 184, 0.25);
}

.track-editor__group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  padding-right: 8px;
  border-right: 1px solid rgba(148, 163, 184, 0.25);
}

.track-editor__group:last-of-type {
  border-right: 0;
}

.track-editor__field {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8rem;
  color: #cbd5e1;
  white-space: nowrap;
}

/* Новый трек: единственные поля формы в редакторе — название и дата похода.
   Поле названия тянется, дата занимает своё — на узком экране строка переносится */
.track-editor__fields {
  display: flex;
  flex-wrap: wrap;
  flex: 1 1 260px;
  gap: 12px;
  align-items: center;
}

.track-editor__fields .track-editor__field input {
  padding: 5px 8px;
  border: 1px solid rgba(148, 163, 184, 0.4);
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.7);
  color: #f8fafc;
  font: inherit;
  font-size: 0.82rem;
}

.track-editor__fields .track-editor__field input:focus-visible {
  outline: 2px solid #38bdf8;
  outline-offset: 1px;
}

.track-editor__field--text {
  flex: 1 1 200px;
  min-width: 0;
}

.track-editor__field--text input {
  width: 100%;
  min-width: 0;
}

.track-editor__button {
  padding: 6px 12px;
  border: 1px solid rgba(148, 163, 184, 0.4);
  border-radius: 8px;
  background: rgba(51, 65, 85, 0.9);
  color: #f8fafc;
  font-size: 0.82rem;
  font-family: inherit;
  line-height: 1.2;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.track-editor__button:hover:not(:disabled) {
  background: rgba(71, 85, 105, 1);
  border-color: rgba(148, 163, 184, 0.7);
}

.track-editor__button:focus-visible {
  outline: 2px solid #38bdf8;
  outline-offset: 2px;
}

.track-editor__button:disabled {
  opacity: 0.45;
  cursor: default;
}

.track-editor__button--mode.is-active,
.track-editor__button.is-active {
  background: #0284c7;
  border-color: #38bdf8;
  font-weight: 600;
}

.track-editor__button--primary {
  background: #0284c7;
  border-color: #38bdf8;
  font-weight: 600;
}

.track-editor__button--primary:hover:not(:disabled) {
  background: #0369a1;
}

.track-editor__button--danger {
  background: rgba(153, 27, 27, 0.9);
  border-color: rgba(248, 113, 113, 0.6);
}

.track-editor__button--danger:hover:not(:disabled) {
  background: rgba(185, 28, 28, 1);
}

.track-editor__button--ghost {
  margin-left: auto;
  background: transparent;
}

.track-editor__button--close {
  padding: 4px 10px;
  font-size: 1.1rem;
  line-height: 1;
}

.track-editor__body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  border-radius: 12px;
  overflow: hidden;
  background: #e2e8f0;
}

.track-editor__map {
  position: absolute;
  inset: 0;
  /* Свой слой: панели и подсказки редактора должны быть выше любых элементов Leaflet */
  z-index: 0;
}

/* В режиме «Добавить точку» курсор показывает, что клик по карте ставит точку */
.track-editor__map.is-add-mode,
.track-editor__map.is-add-mode.leaflet-grab {
  cursor: crosshair;
}

/* Перетаскиваемый маркер выбранной точки: divIcon создаётся в Leaflet, поэтому
   стили достаём через :deep, иначе scoped-атрибут на нём не окажется */
.track-editor__map :deep(.track-editor__handle-wrap) {
  background: transparent;
  border: 0;
}

.track-editor__map :deep(.track-editor__handle) {
  display: block;
  width: 22px;
  height: 22px;
  border: 3px solid #ffffff;
  border-radius: 50%;
  background: #1d4ed8;
  box-shadow: 0 1px 6px rgba(15, 23, 42, 0.5);
  cursor: grab;
}

.track-editor__map :deep(.track-editor__handle):active {
  cursor: grabbing;
}

.leaflet-container {
  font-family: inherit;
}

/* Панель выбора обложки поверх карты: ниже загрузки и подтверждений, но выше
   самой карты. На узком экране растягивается по ширине и занимает не больше
   половины высоты — карта остаётся доступной */
.track-editor__cover {
  position: absolute;
  z-index: 450;
  top: 12px;
  right: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(340px, calc(100% - 24px));
  max-height: calc(100% - 24px);
  padding: 12px;
  overflow-y: auto;
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.96);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.45);
  color: #e2e8f0;
}

.track-editor__cover-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.track-editor__cover-title {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 600;
}

.track-editor__cover-note {
  margin: 4px 0 0;
  color: #94a3b8;
  font-size: 0.76rem;
  line-height: 1.35;
}

/* Загрузка закрывает карту от случайных кликов, а подсказки мышь не
   перехватывают: сквозь них видно трек */
.track-editor__overlay {
  position: absolute;
  inset: 0;
  z-index: 500;
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: center;
  justify-content: center;
  padding: 16px;
  text-align: center;
  background: rgba(226, 232, 240, 0.85);
  color: #1e293b;
}

.track-editor__overlay .track-editor__button {
  background: #1e293b;
  border-color: #1e293b;
}

.track-editor__note {
  position: absolute;
  z-index: 500;
  left: 50%;
  transform: translateX(-50%);
  max-width: calc(100% - 24px);
  margin: 0;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.82);
  color: #e2e8f0;
  font-size: 0.8rem;
  text-align: center;
  pointer-events: none;
}

.track-editor__note--top {
  top: 12px;
}

.track-editor__note--bottom {
  bottom: 12px;
  font-variant-numeric: tabular-nums;
}

.track-editor__confirm {
  position: absolute;
  z-index: 600;
  left: 50%;
  bottom: 20px;
  transform: translateX(-50%);
  width: min(420px, calc(100% - 24px));
  padding: 14px 16px;
  border-radius: 12px;
  background: #f8fafc;
  color: #1e293b;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.45);
}

.track-editor__confirm p {
  margin: 0 0 10px;
  font-size: 0.9rem;
}

.track-editor__confirm-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.track-editor__confirm-actions .track-editor__button {
  background: #e2e8f0;
  border-color: #cbd5e1;
  color: #1e293b;
}

.track-editor__confirm-actions .track-editor__button--primary {
  background: #0284c7;
  border-color: #0284c7;
  color: #ffffff;
}

.track-editor__confirm-actions .track-editor__button--danger {
  background: #b91c1c;
  border-color: #b91c1c;
  color: #ffffff;
}

/* Выделение рамкой: панель с действиями висит над картой, пока подсветка жива.
   Кнопка «Удалить выделенное» появляется вместе с ней, а не сразу после драга */
.track-editor__selection {
  position: absolute;
  z-index: 600;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: center;
  max-width: calc(100% - 24px);
  padding: 8px 12px;
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.92);
  border: 1px solid rgba(96, 165, 250, 0.6);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.45);
}

.track-editor__selection-count {
  font-size: 0.82rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: #dbeafe;
}

/* Очистка привалов: небольшая форма поверх редактора — карта под ней не
   должна принимать клики, поэтому подложка перехватывает их сама */
.track-editor__modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(2, 6, 23, 0.72);
}

.track-editor__modal {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(340px, 100%);
  padding: 16px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: 12px;
  background: #1e293b;
  box-shadow: 0 18px 48px rgba(2, 6, 23, 0.65);
  color: #e2e8f0;
}

.track-editor__modal-title {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 600;
}

.track-editor__modal-note {
  margin: 0;
  font-size: 0.76rem;
  line-height: 1.4;
  color: #94a3b8;
}

.track-editor__modal-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 0.82rem;
  color: #cbd5e1;
}

/* Пояснение к порогу: подпись и мелкая расшифровка под ней, поле — справа */
.track-editor__modal-label {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.track-editor__modal-label small {
  font-size: 0.7rem;
  line-height: 1.3;
  color: #94a3b8;
}

.track-editor__modal-field input {
  width: 110px;
  padding: 5px 8px;
  border: 1px solid rgba(148, 163, 184, 0.4);
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.7);
  color: #f8fafc;
  font: inherit;
  font-size: 0.82rem;
  font-variant-numeric: tabular-nums;
}

.track-editor__modal-field input:focus-visible {
  outline: 2px solid #38bdf8;
  outline-offset: 1px;
}

.track-editor__modal-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}


.track-editor__footer {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  align-items: center;
  justify-content: space-between;
  min-height: 1.6em;
  padding: 0 4px;
  font-size: 0.78rem;
}

.track-editor__hint {
  margin: 0;
  color: #94a3b8;
}

.track-editor__status,
.track-editor__error {
  margin: 0;
}

.track-editor__status {
  color: #a5f3fc;
}

.track-editor__error {
  color: #fca5a5;
}

.track-editor__overlay .track-editor__error {
  color: #b91c1c;
  font-size: 0.9rem;
}

@media (max-width: 640px) {
  .track-editor {
    gap: 6px;
    padding: 8px;
  }

  .track-editor__bar,
  .track-editor__toolbar {
    padding: 8px;
  }

  /* Инструментов на телефоне много: строки переносятся, а панель при
     необходимости прокручивается сама — карта сохраняет свою высоту */
  .track-editor__toolbar {
    max-height: 38vh;
    overflow-y: auto;
  }

  .track-editor__title {
    font-size: 0.95rem;
  }

  .track-editor__toolbar,
  .track-editor__group {
    gap: 6px;
  }

  .track-editor__group {
    padding-right: 0;
    border-right: 0;
    width: 100%;
  }

  .track-editor__button {
    flex: 1 1 auto;
    padding: 6px 8px;
  }

  .track-editor__button--close {
    flex: 0 0 auto;
  }

  .track-editor__field {
    flex: 1 1 100%;
  }

  .track-editor__button--ghost {
    margin-left: 0;
    width: 100%;
  }

  /* Панель выбора обложки на телефоне — во всю ширину карты, но не выше
     половины её высоты: трек остаётся видно */
  .track-editor__cover {
    top: 8px;
    right: 8px;
    left: 8px;
    width: auto;
    max-height: 55%;
  }

  /* Панель выделения на телефоне — во всю ширину карты: кнопки переносятся,
     но не вылезают за край */
  .track-editor__selection {
    left: 8px;
    right: 8px;
    bottom: 12px;
    transform: none;
    max-width: none;
    border-radius: 10px;
  }

  .track-editor__footer {
    font-size: 0.72rem;
  }
}
</style>

