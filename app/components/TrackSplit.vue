<script setup>
// Окно разделения своего трека: показывает полные точки на карте и профиле высоты,
// даёт поставить несколько точек разреза, посмотреть части и сохранить их. Первая
// часть заменяет исходный трек, остальные создаются новыми; фото перепривязываются
// к частям на сервере. Карта и Leaflet подключаются только на клиенте, после
// загрузки точек.
import {
  MAX_TRACK_SPLITS,
  SPLIT_NAME_MAX_LENGTH,
  SPLIT_PART_COLORS,
  buildTrackDistanceIndex,
  countTrackPoints,
  defaultSplitPartName,
  isSplitPositionAllowed,
  nearestSplitPoint,
  nearestSplitPointByDistance,
  splitPartStats,
  splitTrackSegments,
  trackDistanceAtPosition
} from '#shared/utils/trackSplit'
import { fetchTrackFullPoints, splitTrack, toMessage } from '~/utils/trackApi'
import 'leaflet/dist/leaflet.css'

const props = defineProps({
  trackId: { type: String, required: true },
  trackName: { type: String, default: '' }
})

const emit = defineEmits(['close', 'split'])

const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const DEFAULT_CENTER = [43.3499, 42.4453]
const DEFAULT_ZOOM = 8
const FIT_PADDING = [24, 24]
// Промах клика по линии на карте: ближе этого расстояния в пикселях ставим точку
const CLICK_SNAP_PX = 36
// Исходный трек до первого разреза рисуем тем же цветом, что и в редакторе
const WHOLE_TRACK_COLOR = '#d9480f'

// loading — грузим полные точки, error — загрузить не удалось, ready — можно резать
const state = ref('loading')
const loadError = ref('')
const segments = ref([])
const distanceIndex = shallowRef(null)
// Точки разреза всегда отсортированы по ходу трека: { id, segment, index }
const splits = ref([])
// Названия частей и флаги ручной правки: нетронутые обновляются при смене границ
const partNames = ref([])
const nameTouched = ref([])
const errorMessage = ref('')
const noticeMessage = ref('')
const isConfirmOpen = ref(false)
const isSplitting = ref(false)
const splitError = ref('')

const mapEl = ref(null)
const closeButtonEl = ref(null)

let map = null
let leaflet = null
let canvasRenderer = null
let trackLayer = null
let markerLayer = null
let resizeObserver = null
let splitCounter = 0
let renderFrame = 0
let noticeTimer = null
let markerInteractionAt = 0
let bodyOverflow = ''
let alive = true

const distanceFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

const splitPositions = computed(() =>
  splits.value.map(({ segment, index }) => ({ segment, index }))
)

// Результат разреза: пустой список границ — это ещё не ошибка, а одна целая часть
const splitResult = computed(() =>
  splits.value.length
    ? splitTrackSegments(segments.value, splitPositions.value)
    : { ok: false, error: '', parts: [] }
)

const parts = computed(() => {
  if (!splits.value.length) {
    return [{ segments: segments.value, pointCount: countTrackPoints(segments.value) }]
  }

  return splitResult.value.ok ? splitResult.value.parts : []
})

const partCount = computed(() => parts.value.length || splits.value.length + 1)
const partsStats = computed(() => parts.value.map((part) => splitPartStats(part.segments)))
const totalPointCount = computed(() => countTrackPoints(segments.value))
const hasEligiblePoint = computed(() =>
  segments.value.some((segment) => Array.isArray(segment) && segment.length > 2)
)
const canSplit = computed(
  () => state.value === 'ready' && splits.value.length > 0 && splitResult.value.ok && !isSplitting.value
)

function pointForSplit(split) {
  const segment = segments.value[split.segment]
  const point = Array.isArray(segment) ? segment[split.index] : null

  return Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
    ? point
    : null
}

// Номера и расстояния маркеров считаем по отсортированным splits: при перетаскивании
// маркер может обогнать соседний и номера частей поменяются
const markerView = computed(() =>
  splits.value.map((split, index) => {
    const point = pointForSplit(split)
    const distanceM = distanceIndex.value
      ? trackDistanceAtPosition(distanceIndex.value, split)
      : null

    return {
      id: split.id,
      number: index + 1,
      distanceM,
      lat: point ? point[1] : null,
      lon: point ? point[0] : null
    }
  })
)

const profileMarkers = computed(() =>
  markerView.value
    .filter((marker) => Number.isFinite(marker.distanceM))
    .map((marker) => ({
      ...marker,
      color: partColor(marker.number - 1)
    }))
)

function partColor(index) {
  return SPLIT_PART_COLORS[index % SPLIT_PART_COLORS.length]
}

function partDisplayName(index) {
  const typed = typeof partNames.value[index] === 'string' ? partNames.value[index].trim() : ''

  return typed || defaultSplitPartName(props.trackName, index)
}

function distanceLabel(km) {
  const value = Number(km)

  return `${distanceFormat.format(Number.isFinite(value) ? value : 0)} км`
}

function durationLabel(minutes) {
  if (!Number.isFinite(minutes)) return 'время не указано'

  const total = Math.max(0, Math.round(minutes))
  const hours = Math.floor(total / 60)
  const rest = total % 60

  return hours > 0 ? `${hours} ч ${rest} мин` : `${rest} мин`
}

function pluralParts(count) {
  const mod10 = count % 10
  const mod100 = count % 100

  if (mod10 === 1 && mod100 !== 11) return 'часть'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'части'

  return 'частей'
}

function setNotice(text) {
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeMessage.value = text
  noticeTimer = text
    ? setTimeout(() => {
        noticeMessage.value = ''
        noticeTimer = null
      }, 3200)
    : null
}

function clearFeedback() {
  errorMessage.value = ''
  if (noticeTimer) {
    clearTimeout(noticeTimer)
    noticeTimer = null
  }
  noticeMessage.value = ''
}
function reconcileNames() {
  const count = splits.value.length ? splits.value.length + 1 : 0

  if (!count) {
    partNames.value = []
    nameTouched.value = []
    return
  }

  while (partNames.value.length < count) {
    partNames.value.push('')
    nameTouched.value.push(false)
  }

  while (partNames.value.length > count) {
    partNames.value.pop()
    nameTouched.value.pop()
  }

  for (let index = 0; index < count; index++) {
    if (!nameTouched.value[index]) {
      partNames.value[index] = defaultSplitPartName(props.trackName, index)
    }
  }
}

function onNameInput(index, event) {
  partNames.value[index] = String(event?.target?.value ?? '').slice(0, SPLIT_NAME_MAX_LENGTH)
  nameTouched.value[index] = true
}

function comparePositions(a, b) {
  return a.segment - b.segment || a.index - b.index
}

function samePosition(a, b) {
  return a?.segment === b?.segment && a?.index === b?.index
}

function addSplitAtPosition(position) {
  if (state.value !== 'ready' || isConfirmOpen.value || isSplitting.value) return false

  const normalized = { segment: position?.segment, index: position?.index }

  if (!isSplitPositionAllowed(segments.value, normalized)) {
    errorMessage.value = 'В этой точке разделить нельзя — выберите точку на линии трека'
    return false
  }

  if (splits.value.length >= MAX_TRACK_SPLITS) {
    errorMessage.value = `Не больше ${MAX_TRACK_SPLITS} точек разделения`
    return false
  }

  if (splits.value.some((split) => samePosition(split, normalized))) {
    setNotice('Такая точка разделения уже есть')
    return false
  }

  errorMessage.value = ''

  const insertBefore = splits.value.findIndex((split) => comparePositions(split, normalized) > 0)
  const insertIndex = insertBefore === -1 ? splits.value.length : insertBefore

  if (splits.value.length) {
    // Новая граница добавляет часть после insertIndex: названия частей правее
    // сдвигаются, а новая часть получает название по умолчанию
    partNames.value.splice(insertIndex + 1, 0, '')
    nameTouched.value.splice(insertIndex + 1, 0, false)
  }

  splits.value = [...splits.value, { id: `split-${++splitCounter}`, ...normalized }].sort(
    comparePositions
  )
  reconcileNames()
  setNotice(`Точка разделения ${insertIndex + 1} добавлена`)

  return true
}

function updateSplitPosition(id, position) {
  const current = splits.value.find((split) => split.id === id)
  if (!current) return false

  if (!isSplitPositionAllowed(segments.value, position)) {
    setNotice('Точку нельзя поставить на край трека или вне линии')
    return false
  }

  if (splits.value.some((split) => split.id !== id && samePosition(split, position))) {
    setNotice('Такая точка разделения уже есть')
    return false
  }

  if (samePosition(current, position)) return true

  splits.value = splits.value
    .map((split) =>
      split.id === id ? { ...split, segment: position.segment, index: position.index } : split
    )
    .sort(comparePositions)
  reconcileNames()
  errorMessage.value = ''

  return true
}

function removeSplit(id) {
  const index = splits.value.findIndex((split) => split.id === id)
  if (index === -1) return

  const next = splits.value.filter((split) => split.id !== id)

  if (next.length) {
    // Убрали границу — часть справа от неё соединилась с левой
    partNames.value.splice(index + 1, 1)
    nameTouched.value.splice(index + 1, 1)
  }

  splits.value = next
  reconcileNames()
  clearFeedback()

  if (isConfirmOpen.value) isConfirmOpen.value = false
}

function onProfileAdd(payload) {
  if (state.value !== 'ready' || isConfirmOpen.value || isSplitting.value) return

  const nearest = nearestSplitPointByDistance(
    segments.value,
    Number(payload?.distanceM),
    distanceIndex.value
  )

  if (!nearest) {
    errorMessage.value = 'В треке не осталось подходящих точек для разделения'
    return
  }

  addSplitAtPosition(nearest.position)
}

function onProfileRemove(payload) {
  if (payload?.id) removeSplit(payload.id)
}

function partDefaultName(index) {
  return defaultSplitPartName(props.trackName, index)
}



function segmentLatLngs(segment) {
  const result = []

  for (const point of Array.isArray(segment) ? segment : []) {
    if (Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])) {
      result.push([point[1], point[0]])
    }
  }

  return result
}

function renderTrack() {
  if (!trackLayer || !leaflet) return

  trackLayer.clearLayers()

  // Белая подложка повторяет исходные сегменты целиком, цветные линии частей
  // ложатся поверх — на стыках не остаётся белых разрывов
  for (const segment of segments.value) {
    const latLngs = segmentLatLngs(segment)
    if (latLngs.length < 2) continue

    leaflet
      .polyline(latLngs, {
        color: '#ffffff',
        weight: 7,
        opacity: 0.85,
        lineCap: 'round',
        interactive: false,
        renderer: canvasRenderer
      })
      .addTo(trackLayer)
  }

  const whole = !splits.value.length
  const currentParts = parts.value.length ? parts.value : [{ segments: segments.value }]

  currentParts.forEach((part, index) => {
    const color = whole ? WHOLE_TRACK_COLOR : partColor(index)

    for (const segment of part.segments ?? []) {
      const latLngs = segmentLatLngs(segment)
      if (latLngs.length < 2) continue

      leaflet
        .polyline(latLngs, {
          color,
          weight: 4,
          opacity: 0.9,
          lineCap: 'round',
          interactive: false,
          renderer: canvasRenderer
        })
        .addTo(trackLayer)
    }
  })
}

function onMarkerDragEnd(id, marker) {
  if (!marker || !leaflet) return

  const latlng = marker.getLatLng()
  const nearest = nearestSplitPoint(segments.value, latlng.lat, latlng.lng, distanceIndex.value)

  markerInteractionAt = Date.now()
  if (nearest) updateSplitPosition(id, nearest.position)

  // Маркер возвращаем на ближайшую допустимую точку линии, даже если позиция не изменилась
  renderMarkers()
}

function renderMarkers() {
  if (!markerLayer || !leaflet) return

  markerLayer.clearLayers()

  for (const view of markerView.value) {
    if (!Number.isFinite(view.lat) || !Number.isFinite(view.lon)) continue

    const icon = leaflet.divIcon({
      className: 'track-split__marker-wrap',
      html: `<span class="track-split__marker">${view.number}</span>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    })
    const marker = leaflet
      .marker([view.lat, view.lon], {
        icon,
        draggable: true,
        keyboard: false,
        zIndexOffset: 1000
      })
      .addTo(markerLayer)

    marker.bindTooltip(`Точка ${view.number}: перетащите или нажмите, чтобы убрать`, {
      direction: 'top',
      offset: [0, -14]
    })

    let dragging = false

    marker.on('dragstart', () => {
      dragging = true
      markerInteractionAt = Date.now()
    })
    marker.on('dragend', () => {
      markerInteractionAt = Date.now()
      onMarkerDragEnd(view.id, marker)
      setTimeout(() => {
        dragging = false
      }, 250)
    })
    marker.on('click', (event) => {
      markerInteractionAt = Date.now()
      if (event?.originalEvent) leaflet.DomEvent.stopPropagation(event.originalEvent)
      if (!dragging) removeSplit(view.id)
    })
  }
}

function onMapClick(event) {
  if (state.value !== 'ready' || isConfirmOpen.value || isSplitting.value) return
  if (Date.now() - markerInteractionAt < 300) return

  const latlng = event?.latlng
  if (!latlng || !map) return

  const nearest = nearestSplitPoint(segments.value, latlng.lat, latlng.lng, distanceIndex.value)

  if (!nearest?.point) {
    setNotice('Кликните ближе к линии трека')
    return
  }

  const clickPx = map.latLngToContainerPoint(latlng)
  const pointPx = map.latLngToContainerPoint([nearest.point[1], nearest.point[0]])
  const distancePx = clickPx.distanceTo(pointPx)

  if (distancePx > CLICK_SNAP_PX) {
    setNotice('Кликните ближе к линии трека')
    return
  }

  addSplitAtPosition(nearest.position)
}

function scheduleRender() {
  if (!map || renderFrame) return

  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0
    renderTrack()
    renderMarkers()
  })
}

function fitTrack() {
  if (!map || !leaflet) return

  const boundsPoints = []

  for (const segment of segments.value) {
    for (const point of Array.isArray(segment) ? segment : []) {
      if (Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])) {
        boundsPoints.push([point[1], point[0]])
      }
    }
  }

  if (boundsPoints.length) {
    map.fitBounds(leaflet.latLngBounds(boundsPoints), { padding: FIT_PADDING, animate: false })
  } else {
    map.setView(DEFAULT_CENTER, DEFAULT_ZOOM)
  }
}

async function initMap() {
  if (!mapEl.value || map) return

  const L = (await import('leaflet')).default
  if (!alive || !mapEl.value) return

  leaflet = L
  map = L.map(mapEl.value, { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM })

  map.attributionControl.setPrefix(false)
  L.tileLayer(OSM_URL, { maxZoom: 19, attribution: OSM_ATTRIBUTION }).addTo(map)

  canvasRenderer = L.canvas({ padding: 0.5 })
  trackLayer = L.layerGroup().addTo(map)
  markerLayer = L.layerGroup().addTo(map)

  map.on('click', onMapClick)

  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => {
      if (map) map.invalidateSize()
    })
    resizeObserver.observe(mapEl.value)
  }

  // Карта могла получить нулевой размер до отрисовки окна — пересчитываем после кадра
  requestAnimationFrame(() => {
    if (map) map.invalidateSize()
    fitTrack()
    renderTrack()
    renderMarkers()
  })
}

function openConfirm() {
  if (!canSplit.value) return

  splitError.value = ''
  isConfirmOpen.value = true
}

function cancelConfirm() {
  if (isSplitting.value) return
  isConfirmOpen.value = false
  splitError.value = ''
}

function close() {
  if (isSplitting.value) return
  emit('close')
}

function onKeydown(event) {
  if (event.key !== 'Escape') return
  if (isSplitting.value) return

  if (isConfirmOpen.value) {
    event.preventDefault()
    cancelConfirm()
    return
  }

  event.preventDefault()
  close()
}

async function confirmSplit() {
  if (isSplitting.value) return

  if (!splits.value.length || !splitResult.value.ok) {
    splitError.value = splitResult.value.error || 'Добавьте хотя бы одну точку разделения'
    return
  }

  const points = splits.value.map(({ segment, index }) => ({ segment, index }))
  const names = parts.value.map((_, index) => partDisplayName(index))

  isSplitting.value = true
  splitError.value = ''

  try {
    const result = await splitTrack(props.trackId, { points, names })

    if (!result.parts.length) throw new Error('Сервер не вернул созданные треки')

    isSplitting.value = false
    emit('split', {
      sourceTrackId: props.trackId,
      sourceName: props.trackName,
      parts: result.parts
    })
    emit('close')
  } catch (error) {
    splitError.value = toMessage(error, 'Не удалось разделить трек')
    isSplitting.value = false
  }
}

watch(splits, scheduleRender)

onMounted(async () => {
  bodyOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  window.addEventListener('keydown', onKeydown)

  try {
    const loaded = await fetchTrackFullPoints(props.trackId)
    if (!alive) return

    segments.value = loaded.segments
    distanceIndex.value = buildTrackDistanceIndex(loaded.segments)

    if (!loaded.segments.length) {
      state.value = 'error'
      loadError.value = 'В треке нет точек для разделения'
      await nextTick()
      if (alive) closeButtonEl.value?.focus()
      return
    }

    state.value = 'ready'
    await nextTick()
    if (!alive) return

    closeButtonEl.value?.focus()
    await initMap()
  } catch (error) {
    if (!alive) return

    state.value = 'error'
    loadError.value = toMessage(error, 'Не удалось загрузить трек для разделения')
    await nextTick()
    if (alive) closeButtonEl.value?.focus()
  }
})

onBeforeUnmount(() => {
  alive = false
  window.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = bodyOverflow

  if (noticeTimer) {
    clearTimeout(noticeTimer)
    noticeTimer = null
  }

  if (renderFrame) {
    cancelAnimationFrame(renderFrame)
    renderFrame = 0
  }

  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }

  if (map) {
    map.remove()
    map = null
  }

  leaflet = null
  canvasRenderer = null
  trackLayer = null
  markerLayer = null
})
</script>


<template>
  <Teleport to="body">
    <div class="track-split" @click.self="close">
      <div
        class="track-split__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="track-split-title"
      >
        <header class="track-split__header">
          <div class="track-split__heading">
            <p class="track-split__eyebrow">Разделение трека</p>
            <h2 id="track-split-title" class="track-split__title">
              {{ trackName || 'Трек' }}
            </h2>
          </div>
          <button
            ref="closeButtonEl"
            type="button"
            class="track-split__button track-split__button--close"
            aria-label="Закрыть разделение"
            :disabled="isSplitting"
            @click="close"
          >
            ×
          </button>
        </header>

        <div v-if="state === 'loading'" class="track-split__state">
          Загружаем точки трека…
        </div>

        <div v-else-if="state === 'error'" class="track-split__state track-split__state--error">
          <p>{{ loadError || 'Не удалось загрузить трек' }}</p>
          <button type="button" class="track-split__button" @click="close">Закрыть</button>
        </div>

        <template v-else>
          <div class="track-split__body">
            <section class="track-split__map-panel" aria-label="Карта трека">
              <div ref="mapEl" class="track-split__map"></div>
              <p class="track-split__hint track-split__hint--map">
                Кликните по линии трека, чтобы поставить границу. Маркер можно перетащить
                или убрать нажатием.
              </p>
            </section>

            <aside class="track-split__side">
              <div class="track-split__summary">
                <span>Точек: {{ totalPointCount }}</span>
                <span>
                  Точек разделения: {{ splits.length }} / {{ MAX_TRACK_SPLITS }}
                </span>
              </div>

              <p v-if="!hasEligiblePoint" class="track-split__alert">
                В треке слишком мало точек: нужно хотя бы три точки в одном сегменте.
              </p>
              <p v-if="errorMessage" class="track-split__alert" role="alert">
                {{ errorMessage }}
              </p>
              <p v-else-if="noticeMessage" class="track-split__notice" role="status">
                {{ noticeMessage }}
              </p>

              <section class="track-split__profile" aria-label="Профиль высоты для разделения">
                <h3 class="track-split__subtitle">Профиль высоты</h3>
                <ElevationProfile
                  :segments="segments"
                  :split-markers="profileMarkers"
                  split-editable
                  :height="170"
                  @split-add="onProfileAdd"
                  @split-remove="onProfileRemove"
                />
                <p class="track-split__hint">
                  Клик по графику добавляет границу, клик по номеру на графике убирает её.
                </p>
              </section>


              <section v-if="splits.length" class="track-split__parts" aria-label="Части трека">
                <h3 class="track-split__subtitle">
                  Части после разделения:
                  {{ partCount }} {{ pluralParts(partCount) }}
                </h3>

                <div
                  v-for="(stats, index) in partsStats"
                  :key="index"
                  class="track-split__part"
                  :style="{ borderLeftColor: partColor(index) }"
                >
                  <div class="track-split__part-head">
                    <span
                      class="track-split__part-dot"
                      :style="{ backgroundColor: partColor(index) }"
                    />
                    <label class="track-split__part-label" :for="`split-part-name-${index}`">
                      Часть {{ index + 1 }}
                    </label>
                  </div>

                  <input
                    :id="`split-part-name-${index}`"
                    class="track-split__part-input"
                    type="text"
                    :value="partNames[index] ?? ''"
                    :placeholder="partDefaultName(index)"
                    :maxlength="SPLIT_NAME_MAX_LENGTH"
                    :disabled="isSplitting"
                    @input="onNameInput(index, $event)"
                  >

                  <p class="track-split__part-stats">
                    {{ distanceLabel(stats.distanceKm) }}
                    · ↑ {{ stats.ascentM }} м
                    · ↓ {{ stats.descentM }} м
                    · {{ durationLabel(stats.durationMin) }}
                    · {{ stats.pointCount }} тчк.
                  </p>
                </div>
              </section>

              <p v-else class="track-split__empty">
                Поставьте хотя бы одну точку разделения — здесь появятся названия и
                показатели частей.
              </p>
            </aside>
          </div>

          <footer class="track-split__footer">
            <p class="track-split__hint">
              Первая часть заменит исходный трек, остальные части будут созданы новыми.
            </p>
            <div class="track-split__actions">
              <button
                type="button"
                class="track-split__button"
                :disabled="isSplitting"
                @click="close"
              >
                Отмена
              </button>
              <button
                type="button"
                class="track-split__button track-split__button--primary"
                :disabled="!canSplit"
                @click="openConfirm"
              >
                {{
                  splits.length
                    ? `Разделить на ${partCount} ${pluralParts(partCount)}`
                    : 'Поставьте точку разделения'
                }}
              </button>
            </div>
          </footer>
        </template>
      </div>

      <div
        v-if="isConfirmOpen"
        class="track-split__confirm-backdrop"
        @click.self="cancelConfirm"
      >
        <div
          class="track-split__confirm"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="track-split-confirm-title"
        >
          <h3 id="track-split-confirm-title" class="track-split__confirm-title">
            Разделить трек на {{ parts.length }} {{ pluralParts(parts.length) }}?
          </h3>
          <p class="track-split__confirm-text">
            Исходный трек «{{ trackName || 'Трек' }}» станет первой частью, остальные
            части будут созданы новыми. Фото заново привяжутся к подходящим трекам.
          </p>

          <ul class="track-split__confirm-list">
            <li v-for="(part, index) in parts" :key="index">
              <span
                class="track-split__part-dot"
                :style="{ backgroundColor: partColor(index) }"
              />
              <span class="track-split__confirm-name">{{ partDisplayName(index) }}</span>
              <span class="track-split__confirm-distance">
                {{ distanceLabel(partsStats[index]?.distanceKm ?? 0) }}
              </span>
            </li>
          </ul>

          <p v-if="splitError" class="track-split__alert" role="alert">
            {{ splitError }}
          </p>

          <div class="track-split__actions">
            <button
              type="button"
              class="track-split__button"
              :disabled="isSplitting"
              @click="cancelConfirm"
            >
              Назад
            </button>
            <button
              type="button"
              class="track-split__button track-split__button--primary"
              :disabled="isSplitting"
              @click="confirmSplit"
            >
              {{ isSplitting ? 'Разделяем…' : 'Разделить' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>


<style scoped>
/* Окно разделения: тёмный слой поверх приложения, как у редактора трека.
   На широком экране карта и панель частей рядом, на узком — друг под другом */
.track-split {
  position: fixed;
  inset: 0;
  z-index: 2100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  background: rgba(15, 23, 42, 0.88);
  color: #f1f5f9;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.track-split__dialog {
  display: flex;
  flex-direction: column;
  width: min(1400px, 100%);
  height: min(900px, calc(100vh - 24px));
  height: min(900px, calc(100dvh - 24px));
  overflow: hidden;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 16px;
  background: rgba(15, 23, 42, 0.98);
  box-shadow: 0 24px 64px rgba(2, 6, 23, 0.6);
}

.track-split__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex: 0 0 auto;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(30, 41, 59, 0.95);
}

.track-split__heading {
  min-width: 0;
}

.track-split__eyebrow {
  margin: 0 0 2px;
  font-size: 0.72rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #94a3b8;
}

.track-split__title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.track-split__state {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  color: #cbd5e1;
  font-size: 0.9rem;
  text-align: center;
}

.track-split__state--error {
  color: #fecaca;
}

.track-split__state p {
  margin: 0;
}

.track-split__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(320px, 420px);
  flex: 1 1 auto;
  min-height: 0;
}

.track-split__map-panel {
  position: relative;
  min-width: 0;
  min-height: 280px;
  background: #0f172a;
}

.track-split__map {
  position: absolute;
  inset: 0;
  z-index: 0;
}

/* Курсор на карте подсказывает, что клик по линии ставит точку разделения */
.track-split__map.leaflet-grab {
  cursor: crosshair;
}

.track-split__map.leaflet-grabbing {
  cursor: grabbing;
}

.track-split__map :deep(.track-split__marker-wrap) {
  background: transparent;
  border: 0;
}

.track-split__map :deep(.track-split__marker) {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 2px solid #ffffff;
  border-radius: 50%;
  background: #d9480f;
  color: #ffffff;
  font-size: 0.8rem;
  font-weight: 700;
  line-height: 1;
  box-shadow: 0 2px 8px rgba(2, 6, 23, 0.55);
  cursor: grab;
  user-select: none;
}

.track-split__map :deep(.track-split__marker):active {
  cursor: grabbing;
}

.track-split__map :deep(.leaflet-container) {
  font-family: inherit;
}

.track-split__hint {
  margin: 0;
  font-size: 0.76rem;
  line-height: 1.4;
  color: #94a3b8;
}

.track-split__hint--map {
  position: absolute;
  z-index: 650;
  left: 12px;
  bottom: 12px;
  max-width: min(420px, calc(100% - 24px));
  padding: 6px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.86);
  border: 1px solid rgba(148, 163, 184, 0.25);
  color: #e2e8f0;
}

.track-split__side {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  padding: 14px;
  overflow-y: auto;
  border-left: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(15, 23, 42, 0.75);
}

.track-split__summary {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  font-size: 0.78rem;
  color: #cbd5e1;
}

.track-split__alert,
.track-split__notice {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 0.8rem;
  line-height: 1.35;
}

.track-split__alert {
  background: rgba(153, 27, 27, 0.35);
  border: 1px solid rgba(248, 113, 113, 0.45);
  color: #fecaca;
}

.track-split__notice {
  background: rgba(14, 116, 144, 0.3);
  border: 1px solid rgba(56, 189, 248, 0.4);
  color: #e0f2fe;
}

.track-split__subtitle {
  margin: 0 0 6px;
  font-size: 0.86rem;
  font-weight: 600;
  color: #e2e8f0;
}

.track-split__profile,
.track-split__parts {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.track-split__parts {
  gap: 8px;
}

.track-split__part {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 11px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  border-left: 4px solid #e8590c;
  border-radius: 10px;
  background: rgba(30, 41, 59, 0.85);
}

.track-split__part-head {
  display: flex;
  align-items: center;
  gap: 7px;
}

.track-split__part-dot {
  display: inline-block;
  flex: 0 0 auto;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #e8590c;
}

.track-split__part-label {
  font-size: 0.78rem;
  font-weight: 600;
  color: #cbd5e1;
}

.track-split__part-input {
  width: 100%;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid rgba(148, 163, 184, 0.4);
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.7);
  color: #f8fafc;
  font: inherit;
  font-size: 0.82rem;
}

.track-split__part-input::placeholder {
  color: #64748b;
}

.track-split__part-input:focus-visible {
  outline: 2px solid #38bdf8;
  outline-offset: 1px;
}

.track-split__part-input:disabled {
  opacity: 0.6;
}

.track-split__part-stats {
  margin: 0;
  font-size: 0.74rem;
  line-height: 1.35;
  color: #94a3b8;
}

.track-split__empty {
  margin: 0;
  padding: 10px 12px;
  border: 1px dashed rgba(148, 163, 184, 0.35);
  border-radius: 10px;
  font-size: 0.8rem;
  line-height: 1.4;
  color: #94a3b8;
}

.track-split__footer {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  padding: 10px 16px;
  border-top: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(30, 41, 59, 0.95);
}

.track-split__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: flex-end;
}

.track-split__button {
  padding: 7px 13px;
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

.track-split__button:hover:not(:disabled) {
  background: rgba(71, 85, 105, 1);
  border-color: rgba(148, 163, 184, 0.7);
}

.track-split__button:focus-visible {
  outline: 2px solid #38bdf8;
  outline-offset: 2px;
}

.track-split__button:disabled {
  opacity: 0.45;
  cursor: default;
}

.track-split__button--primary {
  background: #0284c7;
  border-color: #38bdf8;
  font-weight: 600;
}

.track-split__button--primary:hover:not(:disabled) {
  background: #0369a1;
}

.track-split__button--close {
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  padding: 0;
  font-size: 1.2rem;
  line-height: 1;
}


.track-split__confirm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(2, 6, 23, 0.72);
}

.track-split__confirm {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(480px, 100%);
  max-height: calc(100vh - 32px);
  max-height: calc(100dvh - 32px);
  padding: 18px;
  overflow-y: auto;
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: 14px;
  background: #1e293b;
  box-shadow: 0 18px 48px rgba(2, 6, 23, 0.65);
}

.track-split__confirm-title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
}

.track-split__confirm-text {
  margin: 0;
  font-size: 0.86rem;
  line-height: 1.45;
  color: #cbd5e1;
}

.track-split__confirm-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 0.82rem;
}

.track-split__confirm-list li {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.track-split__confirm-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-split__confirm-distance {
  flex: 0 0 auto;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 860px) {
  .track-split {
    align-items: stretch;
    padding: 0;
  }

  .track-split__dialog {
    width: 100%;
    height: 100%;
    max-height: none;
    border: 0;
    border-radius: 0;
  }

  .track-split__body {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }

  .track-split__map-panel {
    flex: 0 0 auto;
    height: 42vh;
    min-height: 220px;
  }

  .track-split__side {
    overflow: visible;
    border-left: 0;
    border-top: 1px solid rgba(148, 163, 184, 0.25);
  }

  .track-split__footer {
    justify-content: stretch;
  }

  .track-split__footer .track-split__actions {
    justify-content: stretch;
    width: 100%;
  }

  .track-split__footer .track-split__button {
    flex: 1 1 140px;
  }
}
</style>

