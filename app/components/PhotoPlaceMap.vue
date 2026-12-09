<script setup>
// Карта для ручной постановки фото: клик по карте ставит маркер и отдаёт координаты
// наверх. Leaflet работает только в браузере, поэтому компонент оборачивается
// в <ClientOnly> на странице
import 'leaflet/dist/leaflet.css'
import { setupLeafletDefaultIcon } from '~/utils/leafletIcons'

const props = defineProps({
  lat: { type: Number, default: null },
  lng: { type: Number, default: null }
})

const emit = defineEmits(['pick'])

// Эльбрус (западная вершина) — тот же вид по умолчанию, что и у главной карты
const DEFAULT_CENTER = [43.3499, 42.4453]
const DEFAULT_ZOOM = 6
const PICK_ZOOM = 13
const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

const mapEl = ref(null)

let map = null
let leaflet = null
let marker = null

const hasPoint = () => Number.isFinite(props.lat) && Number.isFinite(props.lng)

function setMarker(lat, lng) {
  if (!map || !leaflet) return

  if (marker) {
    marker.setLatLng([lat, lng])
  } else {
    marker = leaflet.marker([lat, lng]).addTo(map)
  }
}

onMounted(async () => {
  // Leaflet обращается к window при импорте — грузим только на клиенте
  const L = (await import('leaflet')).default

  if (!mapEl.value) return

  leaflet = L
  // Показывать стандартную метку без 404 на картинку (см. utils/leafletIcons.js)
  setupLeafletDefaultIcon(L)

  const center = hasPoint() ? [props.lat, props.lng] : DEFAULT_CENTER

  map = L.map(mapEl.value, {
    center,
    zoom: hasPoint() ? PICK_ZOOM : DEFAULT_ZOOM,
    zoomControl: true
  })
  map.attributionControl.setPrefix(false)

  L.tileLayer(OSM_URL, { maxZoom: 19, attribution: OSM_ATTRIBUTION }).addTo(map)

  if (hasPoint()) setMarker(props.lat, props.lng)

  map.on('click', (event) => {
    const { lat, lng } = event.latlng

    setMarker(lat, lng)
    emit('pick', { lat, lng })
  })
})

// Фото выбрали в списке — показываем его точку на карте
watch(
  () => [props.lat, props.lng],
  ([lat, lng]) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !map) return

    setMarker(lat, lng)
    map.setView([lat, lng], Math.max(map.getZoom(), PICK_ZOOM), { animate: false })
  }
)

onBeforeUnmount(() => {
  if (!map) return

  map.remove()
  map = null
  leaflet = null
  marker = null
})
</script>

<template>
  <div ref="mapEl" class="photo-place-map" role="application" aria-label="Карта для места фото" />
</template>

<style scoped>
.photo-place-map {
  width: 100%;
  height: 280px;
  border-radius: 12px;
  overflow: hidden;
  background: #e2e8f0;
}

@media (max-width: 600px) {
  .photo-place-map {
    height: 220px;
  }
}
</style>
