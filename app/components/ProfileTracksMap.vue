<script setup>
// Лёгкая карта публичного профиля: только линии публичных треков, без загрузки,
// редактирования, фото и панели списка. Leaflet подключается на клиенте динамически
import 'leaflet/dist/leaflet.css'
import { mapTrackLineStyles } from '#shared/utils/mapTrackStyle'

const props = defineProps({
  username: { type: String, required: true },
  isOwner: { type: Boolean, default: false }
})

const emit = defineEmits(['ready'])

const mapEl = ref(null)
const state = ref('loading')
const errorMessage = ref('')
let map = null
let leaflet = null
let tracksBounds = null

const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

// Линии на карте профиля — из настроек смотрящего. Выбранного трека здесь нет,
// поэтому все линии — цветом «остальных треков»
const { mapStyle } = useProfile()
const trackLine = computed(() => mapTrackLineStyles(mapStyle.value).other)

function lineBounds(lines) {
  let minLat = Infinity
  let minLon = Infinity
  let maxLat = -Infinity
  let maxLon = -Infinity

  for (const line of lines) {
    for (const [lat, lon] of line) {
      if (lat < minLat) minLat = lat
      if (lat > maxLat) maxLat = lat
      if (lon < minLon) minLon = lon
      if (lon > maxLon) maxLon = lon
    }
  }

  return Number.isFinite(minLat) ? [[minLat, minLon], [maxLat, maxLon]] : null
}

function fitTracks() {
  if (!map || !tracksBounds) return

  map.invalidateSize()
  map.fitBounds(tracksBounds, { padding: [24, 24], animate: false })
}

onMounted(async () => {
  try {
    const [{ default: L }, payload] = await Promise.all([
      import('leaflet'),
      $fetch(`/api/users/${encodeURIComponent(props.username)}/map`)
    ])
    leaflet = L

    if (!mapEl.value) return

    map = leaflet.map(mapEl.value, {
      scrollWheelZoom: false,
      zoomControl: true,
      attributionControl: true
    }).setView([43.3499, 42.4453], 5)
    // Как на главной карте: без флага Leaflet рядом с © OpenStreetMap contributors
    map.attributionControl.setPrefix(false)

    leaflet.tileLayer(OSM_URL, { attribution: OSM_ATTRIBUTION }).addTo(map)

    const tracks = Array.isArray(payload?.tracks) ? payload.tracks : []
    const lines = []

    for (const track of tracks) {
      for (const rawLine of Array.isArray(track.coords) ? track.coords : []) {
        const points = (Array.isArray(rawLine) ? rawLine : [])
          .filter(
            (point) =>
              Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
          )
          .map(([lon, lat]) => [lat, lon])

        if (points.length < 2) continue

        lines.push(points)
        leaflet
          .polyline(points, trackLine.value)
          .bindTooltip(track.name || 'Без названия', { sticky: true })
          .addTo(map)
      }
    }

    const bounds = lineBounds(lines)
    if (bounds) {
      tracksBounds = leaflet.latLngBounds(bounds)
      fitTracks()
      map.on('resize', fitTracks)
    }

    state.value = tracks.length ? 'ready' : 'empty'
    emit('ready', tracks.length)
  } catch (error) {
    state.value = 'error'
    errorMessage.value = error?.data?.message || 'Не удалось загрузить карту походов'
  }
})

onBeforeUnmount(() => {
  map?.off('resize', fitTracks)
  map?.remove()
  map = null
  leaflet = null
  tracksBounds = null
})
</script>

<template>
  <section class="profile-map" aria-labelledby="profile-map-title">
    <div class="profile-map__head">
      <h2 id="profile-map-title" class="profile-map__title">Карта походов</h2>
      <NuxtLink
        class="profile-map__open"
        :to="isOwner ? { path: '/map' } : { path: '/map', query: { user: username } }"
      >
        Открыть на большой карте
      </NuxtLink>
    </div>

    <div class="profile-map__wrap">
      <div ref="mapEl" class="profile-map__canvas" />
      <p v-if="state === 'loading'" class="profile-map__hint">Загружаем карту…</p>
      <p v-else-if="state === 'empty'" class="profile-map__hint">Пока нет треков для карты</p>
      <p v-else-if="state === 'error'" class="profile-map__hint profile-map__hint--error" role="alert">
        {{ errorMessage }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.profile-map {
  padding: 16px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.profile-map__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 12px;
}

.profile-map__title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.profile-map__open {
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 700;
  text-decoration: none;
}

.profile-map__open:hover {
  text-decoration: underline;
}

.profile-map__open:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
  border-radius: 6px;
}

.profile-map__wrap {
  position: relative;
  height: 320px;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  border-radius: 16px;
  background: var(--surface-soft);
}

.profile-map__canvas {
  width: 100%;
  height: 100%;
}

.profile-map__hint {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 16px;
  background: color-mix(in srgb, var(--surface) 82%, transparent);
  color: var(--stone);
  font-size: 14px;
  text-align: center;
}

.profile-map__hint--error {
  color: var(--danger);
}

@media (max-width: 700px) {
  .profile-map {
    padding: 12px;
  }

  .profile-map__wrap {
    height: 260px;
  }
}
</style>
